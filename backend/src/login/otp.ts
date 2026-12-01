// Phone OTP: 6-digit codes, stored as HMAC (keyed by JWT_SECRET), 5-minute expiry, 5 attempts per code,
// rate limits per phone (1 per 60 s, 5 per hour) and per IP (20 per hour, in memory).
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gt, isNull, lt, sql } from "drizzle-orm";
import { config, isProduction } from "../config.js";
import { db, schema } from "../db/index.js";
import { AuthError } from "./accounts.js";
import { smsSender } from "./sms.js";

export const OTP_TTL_SEC = 300;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_SEC = 60;
export const OTP_PER_HOUR = 5;
const IP_PER_HOUR = 20;

/** Phone login is available when SMS really delivers, or outside production (console sender). */
export const phoneLoginEnabled = smsSender.delivers || !isProduction;

/** Normalizes to E.164 ("+998901234567"). Bare 9-digit numbers are treated as Uzbek. */
export function normalizePhone(input: string): string {
  let d = input.replace(/[^\d]/g, "");
  if (d.length === 9) d = `998${d}`;
  if (d.length < 10 || d.length > 15) throw new AuthError(400, "invalid_phone");
  return `+${d}`;
}

export function hashCode(phone: string, code: string) {
  return createHmac("sha256", config.JWT_SECRET).update(`otp:${phone}:${code}`).digest("hex");
}

const ipHits = new Map<string, number[]>();
function ipLimited(ip: string) {
  const now = Date.now();
  const hits = (ipHits.get(ip) ?? []).filter((t) => now - t < 3_600_000);
  hits.push(now);
  ipHits.set(ip, hits);
  return hits.length > IP_PER_HOUR;
}

export async function requestOtp(rawPhone: string, ip: string): Promise<{ phone: string; expiresIn: number; devCode?: string }> {
  const phone = normalizePhone(rawPhone);
  const hourAgo = new Date(Date.now() - 3_600_000);
  const recent = await db
    .select({ createdAt: schema.phoneOtps.createdAt })
    .from(schema.phoneOtps)
    .where(and(eq(schema.phoneOtps.phone, phone), gt(schema.phoneOtps.createdAt, hourAgo)))
    .orderBy(desc(schema.phoneOtps.createdAt));
  if (recent[0]) {
    const wait = OTP_RESEND_SEC - Math.floor((Date.now() - recent[0].createdAt.getTime()) / 1000);
    if (wait > 0) throw new AuthError(429, "too_soon", { retryAfter: wait });
  }
  if (recent.length >= OTP_PER_HOUR) throw new AuthError(429, "too_many_requests", { retryAfter: 3600 });
  if (ipLimited(ip)) throw new AuthError(429, "too_many_requests", { retryAfter: 3600 });

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  // Only the newest code is valid.
  await db.update(schema.phoneOtps).set({ consumedAt: new Date() }).where(and(eq(schema.phoneOtps.phone, phone), isNull(schema.phoneOtps.consumedAt)));
  await db.insert(schema.phoneOtps).values({ phone, codeHash: hashCode(phone, code), expiresAt: new Date(Date.now() + OTP_TTL_SEC * 1000), ip });
  await smsSender.send(phone, `Ilm-Mate tasdiqlash kodi: ${code}`);
  // Housekeeping: drop day-old rows.
  await db.delete(schema.phoneOtps).where(lt(schema.phoneOtps.createdAt, new Date(Date.now() - 86_400_000)));
  return { phone, expiresIn: OTP_TTL_SEC, ...(!smsSender.delivers && !isProduction ? { devCode: code } : {}) };
}

/** Returns the normalized phone on success; throws AuthError otherwise. A code can be used once. */
export async function verifyOtp(rawPhone: string, code: string): Promise<string> {
  const phone = normalizePhone(rawPhone);
  if (!/^\d{6}$/.test(code)) throw new AuthError(400, "invalid_code");
  const row = await db.query.phoneOtps.findFirst({
    where: and(eq(schema.phoneOtps.phone, phone), isNull(schema.phoneOtps.consumedAt), gt(schema.phoneOtps.expiresAt, new Date())),
    orderBy: desc(schema.phoneOtps.createdAt),
  });
  if (!row) throw new AuthError(400, "code_expired");
  // Atomically spend one attempt; fails once the limit is reached.
  const [spent] = await db
    .update(schema.phoneOtps)
    .set({ attempts: sql`${schema.phoneOtps.attempts} + 1` })
    .where(and(eq(schema.phoneOtps.id, row.id), lt(schema.phoneOtps.attempts, OTP_MAX_ATTEMPTS)))
    .returning({ attempts: schema.phoneOtps.attempts });
  if (!spent) throw new AuthError(429, "too_many_attempts");
  const ok = timingSafeEqual(Buffer.from(hashCode(phone, code), "hex"), Buffer.from(row.codeHash, "hex"));
  if (!ok) {
    const attemptsLeft = OTP_MAX_ATTEMPTS - spent.attempts;
    throw new AuthError(attemptsLeft > 0 ? 400 : 429, attemptsLeft > 0 ? "invalid_code" : "too_many_attempts", { attemptsLeft });
  }
  const [used] = await db
    .update(schema.phoneOtps)
    .set({ consumedAt: new Date() })
    .where(and(eq(schema.phoneOtps.id, row.id), isNull(schema.phoneOtps.consumedAt)))
    .returning({ id: schema.phoneOtps.id });
  if (!used) throw new AuthError(400, "code_expired");
  return phone;
}
