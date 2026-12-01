// Pluggable email sender for email + password login. Resend (REST API) when RESEND_API_KEY is set; otherwise a console
// sender that logs the message and keeps a small in-memory outbox (dev / tests: GET /api/auth/email/dev-outbox).
import { config } from "../config.js";

export interface Email {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface Mailer {
  /** true when messages really reach the inbox (false for the console sender). */
  readonly delivers: boolean;
  send(m: Email): Promise<void>;
}

export interface OutboxItem extends Email {
  at: number;
}

export class ConsoleMailer implements Mailer {
  readonly delivers = false;
  readonly outbox: OutboxItem[] = [];
  async send(m: Email) {
    this.outbox.unshift({ ...m, at: Date.now() });
    this.outbox.length = Math.min(this.outbox.length, 200);
    console.log(`[mail:console] to ${m.to}: ${m.subject}\n${m.text}`);
  }
}

export class ResendMailer implements Mailer {
  readonly delivers = true;
  async send(m: Email) {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${config.RESEND_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ from: config.EMAIL_FROM, to: [m.to], subject: m.subject, html: m.html, text: m.text }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) {
      const body = await r.text().catch(() => "");
      throw new Error(`resend ${r.status}: ${body.slice(0, 300)}`);
    }
  }
}

export const mailer: Mailer = config.RESEND_API_KEY ? new ResendMailer() : new ConsoleMailer();

// ---------- Templates (Uzbek) ----------
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function layout(title: string, paragraphs: string[], button?: { label: string; url: string }, footnote?: string) {
  const ps = paragraphs.map((p) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#2b2b2b">${esc(p)}</p>`).join("");
  const btn = button
    ? `<p style="margin:22px 0"><a href="${esc(button.url)}" style="display:inline-block;background:#3f8a24;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;border-radius:10px">${esc(button.label)}</a></p>
<p style="margin:0 0 14px;font-size:13px;line-height:1.5;color:#6b6b6b">Tugma ishlamasa, havolani brauzerga nusxalang:<br><a href="${esc(button.url)}" style="color:#3f8a24;word-break:break-all">${esc(button.url)}</a></p>`
    : "";
  const foot = footnote ? `<p style="margin:18px 0 0;font-size:13px;line-height:1.5;color:#6b6b6b">${esc(footnote)}</p>` : "";
  const html = `<!doctype html><html lang="uz"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#f4f3ef;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f3ef;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;padding:28px">
<tr><td>
<p style="margin:0 0 18px;font-size:18px;font-weight:700;color:#3f8a24">Ilm-Mate</p>
<h1 style="margin:0 0 16px;font-size:21px;line-height:1.3;color:#1a1a1a">${esc(title)}</h1>
${ps}${btn}${foot}
</td></tr></table>
<p style="margin:16px 0 0;font-size:12px;color:#8a8a8a">Ilm-Mate · bilim duellari</p>
</td></tr></table></body></html>`;
  const text = [title, "", ...paragraphs, ...(button ? ["", `${button.label}: ${button.url}`] : []), ...(footnote ? ["", footnote] : []), "", "— Ilm-Mate"].join("\n");
  return { html, text };
}

const IGNORE = "Agar bu so‘rovni siz yubormagan bo‘lsangiz, xatni e’tiborsiz qoldiring.";

export const templates = {
  verify: (to: string, url: string, hours: number): Email => ({
    to,
    subject: "Ilm-Mate: emailingizni tasdiqlang",
    ...layout(
      "Emailingizni tasdiqlang",
      ["Ilm-Mate’da ro‘yxatdan o‘tganingiz uchun rahmat!", `Hisobingizni faollashtirish uchun quyidagi tugmani bosing. Havola ${hours} soat amal qiladi.`],
      { label: "Emailni tasdiqlash", url },
      IGNORE,
    ),
  }),
  link: (to: string, url: string, hours: number): Email => ({
    to,
    subject: "Ilm-Mate: email va parolni ulash",
    ...layout(
      "Email va parolni ulang",
      ["Ilm-Mate hisobingizga shu email va parol bilan kirish so‘raldi.", `Tasdiqlash uchun tugmani bosing. Havola ${hours} soat amal qiladi.`],
      { label: "Tasdiqlash", url },
      IGNORE,
    ),
  }),
  alreadyRegistered: (to: string, loginUrl: string, resetUrl: string): Email => ({
    to,
    subject: "Ilm-Mate: bu email allaqachon ro‘yxatdan o‘tgan",
    ...layout(
      "Sizda allaqachon hisob bor",
      [
        "Kimdir (ehtimol siz) shu email bilan Ilm-Mate’da qayta ro‘yxatdan o‘tmoqchi bo‘ldi.",
        `Hisobingizga kirish: ${loginUrl}`,
        "Parolni unutgan bo‘lsangiz, uni tiklashingiz mumkin.",
      ],
      { label: "Parolni tiklash", url: resetUrl },
      IGNORE,
    ),
  }),
  reset: (to: string, url: string, minutes: number): Email => ({
    to,
    subject: "Ilm-Mate: parolni tiklash",
    ...layout(
      "Parolni tiklash",
      ["Hisobingiz uchun parolni tiklash so‘raldi.", `Yangi parol o‘rnatish uchun tugmani bosing. Havola ${minutes} daqiqa amal qiladi va bir marta ishlaydi.`],
      { label: "Yangi parol o‘rnatish", url },
      IGNORE,
    ),
  }),
  passwordChanged: (to: string): Email => ({
    to,
    subject: "Ilm-Mate: parolingiz o‘zgartirildi",
    ...layout(
      "Parolingiz o‘zgartirildi",
      ["Ilm-Mate hisobingiz paroli hozirgina o‘zgartirildi.", "Agar buni siz qilmagan bo‘lsangiz, darhol “Parolni unutdingizmi?” orqali yangi parol o‘rnating."],
    ),
  }),
};
