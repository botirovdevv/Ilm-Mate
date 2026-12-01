// Telegram Login Widget verification (https://core.telegram.org/widgets/login#checking-authorization).
// data_check_string = all received fields except `hash`, sorted by key, "key=value" joined by "\n";
// hash must equal hex(HMAC-SHA256(data_check_string, key = SHA256(bot_token))).
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export type TelegramVerifyResult =
  | { ok: true; user: { id: string; firstName: string; lastName?: string; username?: string; photoUrl?: string } }
  | { ok: false; reason: "missing_fields" | "bad_hash" | "expired" };

export function telegramCheckString(data: Record<string, unknown>): string {
  return Object.keys(data)
    .filter((k) => k !== "hash" && data[k] !== undefined && data[k] !== null)
    .sort()
    .map((k) => `${k}=${String(data[k])}`)
    .join("\n");
}

export function telegramHash(data: Record<string, unknown>, botToken: string): string {
  const secret = createHash("sha256").update(botToken).digest();
  return createHmac("sha256", secret).update(telegramCheckString(data)).digest("hex");
}

/** Pure check (no I/O). `nowSec` is injectable for tests. */
export function verifyTelegramAuth(
  data: Record<string, unknown>,
  botToken: string,
  maxAgeSec: number,
  nowSec = Math.floor(Date.now() / 1000),
): TelegramVerifyResult {
  const hash = typeof data.hash === "string" ? data.hash : "";
  if (!botToken || !/^[0-9a-f]{64}$/i.test(hash) || data.id == null || data.auth_date == null) return { ok: false, reason: "missing_fields" };
  const expected = Buffer.from(telegramHash(data, botToken), "hex");
  const got = Buffer.from(hash, "hex");
  if (got.length !== expected.length || !timingSafeEqual(got, expected)) return { ok: false, reason: "bad_hash" };
  const authDate = Number(data.auth_date);
  // Allow 60 s of clock skew into the future.
  if (!Number.isFinite(authDate) || nowSec - authDate > maxAgeSec || authDate - nowSec > 60) return { ok: false, reason: "expired" };
  const s = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  return {
    ok: true,
    user: { id: String(data.id), firstName: s(data.first_name) ?? "Telegram", lastName: s(data.last_name), username: s(data.username), photoUrl: s(data.photo_url) },
  };
}
