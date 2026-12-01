// Pluggable SMS sender for phone OTP. Pick with SMS_PROVIDER.
import { config } from "../config.js";

export interface SmsSender {
  /** true when messages really reach the phone (false for the console sender). */
  readonly delivers: boolean;
  send(phone: string, text: string): Promise<void>;
}

/** Dev sender: prints the SMS to the server log. */
export class ConsoleSmsSender implements SmsSender {
  readonly delivers = false;
  async send(phone: string, text: string) {
    console.log(`[sms:console] to ${phone}: ${text}`);
  }
}

/**
 * Eskiz.uz adapter. STUB: sketched from Eskiz's public API (POST /api/auth/login, POST /api/message/sms/send)
 * but not tested against a real account. Needs ESKIZ_EMAIL, ESKIZ_PASSWORD, ESKIZ_FROM (sender id, default "4546").
 * Eskiz also requires the SMS text template to be approved in their cabinet before production sending.
 */
export class EskizSmsSender implements SmsSender {
  readonly delivers = true;
  private token: string | null = null;
  private readonly base = "https://notify.eskiz.uz/api";

  private async login(): Promise<string> {
    const form = new FormData();
    form.set("email", config.ESKIZ_EMAIL);
    form.set("password", config.ESKIZ_PASSWORD);
    const r = await fetch(`${this.base}/auth/login`, { method: "POST", body: form });
    if (!r.ok) throw new Error(`eskiz login ${r.status}`);
    const j = (await r.json()) as { data?: { token?: string } };
    if (!j.data?.token) throw new Error("eskiz login: no token");
    this.token = j.data.token;
    return this.token;
  }

  async send(phone: string, text: string) {
    const post = (token: string) => {
      const form = new FormData();
      form.set("mobile_phone", phone.replace(/^\+/, ""));
      form.set("message", text);
      form.set("from", config.ESKIZ_FROM);
      return fetch(`${this.base}/message/sms/send`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: form });
    };
    let r = await post(this.token ?? (await this.login()));
    if (r.status === 401) r = await post(await this.login()); // token expired
    if (!r.ok) throw new Error(`eskiz send ${r.status}`);
  }
}

export const smsSender: SmsSender =
  config.SMS_PROVIDER === "eskiz" && config.ESKIZ_EMAIL && config.ESKIZ_PASSWORD ? new EskizSmsSender() : new ConsoleSmsSender();
