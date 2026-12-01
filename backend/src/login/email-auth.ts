// Email + password login (routes in routes/auth.ts, endpoints in CLAUDE.md → Auth).
// - Sign-up keeps the pending account (argon2id hash + name) in `email_tokens` until the emailed link is opened; only
//   then the user is created. So login works only with a verified email (unverified → 403 `email_not_verified`).
// - Links carry a random 32-byte token; only its SHA-256 is stored. Verify: 24 h, reset: 60 min, single use.
// - Never reveals whether an email has an account on register / resend / forgot (same response; an existing owner
//   gets an "already registered" email instead).
// - Rate limits (in memory, per process): emails per address 1 per EMAIL_RESEND_SEC (60 s) + 5/h, per IP 20/h; login failures per address
//   10/15 min, attempts per IP 50/15 min; token checks per IP 30/15 min.
import { createHash, randomBytes } from "node:crypto";
import { hash as argonHash, verify as argonVerify } from "@node-rs/argon2";
import { and, desc, eq, gt, isNull, lt } from "drizzle-orm";
import { config, isProduction } from "../config.js";
import { db, schema } from "../db/index.js";
import { AuthError, createUser, provisionalUsername, type DbUser } from "./accounts.js";
import { mailer, templates, type Email } from "./mailer.js";

export const emailLoginEnabled = mailer.delivers || !isProduction;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;
export const VERIFY_TTL_H = 24;
export const RESET_TTL_MIN = 60;
const EMAIL_RESEND_SEC = config.EMAIL_RESEND_SEC;
const EMAIL_PER_HOUR = 5;
const IP_EMAILS_PER_HOUR = 20;
const LOGIN_FAILS_PER_EMAIL = 10;
const LOGIN_PER_IP = 50;
const TOKEN_CHECKS_PER_IP = 30;
const WINDOW_15M = 15 * 60_000;
const HOUR = 3_600_000;

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;
export function normalizeEmail(raw: string) {
  const e = raw.trim().toLowerCase();
  if (e.length > 254 || !EMAIL_RE.test(e)) throw new AuthError(400, "invalid_email");
  return e;
}

export function checkPassword(p: string) {
  if (typeof p !== "string" || p.length < PASSWORD_MIN) throw new AuthError(400, "weak_password", { min: PASSWORD_MIN });
  if (p.length > PASSWORD_MAX) throw new AuthError(400, "password_too_long", { max: PASSWORD_MAX });
  if (!p.trim()) throw new AuthError(400, "weak_password", { min: PASSWORD_MIN });
}

// argon2id, OWASP minimum profile (19 MiB, t=2, p=1) — the library defaults.
const hashPassword = (p: string) => argonHash(p);
const verifyPassword = (h: string, p: string) => argonVerify(h, p).catch(() => false);
/** Spent on unknown emails so a miss costs as long as a hit. */
let dummyHash: Promise<string> | null = null;
const burn = async (p: string) => verifyPassword(await (dummyHash ??= hashPassword("not-a-real-password")), p);

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const newToken = () => randomBytes(32).toString("base64url");

// ---------- In-memory sliding-window counters ----------
const windows = new Map<string, number[]>();
function recent(key: string, windowMs: number) {
  const now = Date.now();
  const hits = (windows.get(key) ?? []).filter((t) => now - t < windowMs);
  windows.set(key, hits);
  return hits;
}
const record = (key: string) => windows.get(key)!.push(Date.now());
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of windows) if (!v.length || now - v[v.length - 1] > HOUR) windows.delete(k);
}, 10 * 60_000).unref();

/** Every request that may send an email. Counted whether or not the address has an account (no enumeration). */
function limitEmailSend(email: string, ip: string) {
  const perEmail = recent(`send:e:${email}`, HOUR);
  const last = perEmail[perEmail.length - 1];
  if (last) {
    const wait = EMAIL_RESEND_SEC - Math.floor((Date.now() - last) / 1000);
    if (wait > 0) throw new AuthError(429, "too_soon", { retryAfter: wait });
  }
  if (perEmail.length >= EMAIL_PER_HOUR) throw new AuthError(429, "too_many_requests", { retryAfter: Math.ceil((perEmail[0] + HOUR - Date.now()) / 1000) });
  const perIp = recent(`send:ip:${ip}`, HOUR);
  if (perIp.length >= IP_EMAILS_PER_HOUR) throw new AuthError(429, "too_many_requests", { retryAfter: Math.ceil((perIp[0] + HOUR - Date.now()) / 1000) });
  record(`send:e:${email}`);
  record(`send:ip:${ip}`);
}

function limitTokenCheck(ip: string) {
  if (recent(`tok:ip:${ip}`, WINDOW_15M).length >= TOKEN_CHECKS_PER_IP) throw new AuthError(429, "too_many_attempts", { retryAfter: 900 });
  record(`tok:ip:${ip}`);
}

// ---------- Links ----------
export type Locale = "uz" | "ru" | "en";
const appLink = (locale: Locale | undefined, path: string) => `${config.APP_URL.replace(/\/$/, "")}${!locale || locale === "uz" ? "" : `/${locale}`}${path}`;

async function deliver(m: Email) {
  try {
    await mailer.send(m);
  } catch (e) {
    console.error("[mail] send failed:", e);
    throw new AuthError(502, "email_send_failed");
  }
}

async function issueToken(v: { kind: "verify" | "reset"; email: string; userId?: string | null; passwordHash?: string | null; name?: string | null; ip: string }) {
  const token = newToken();
  const ttl = v.kind === "verify" ? VERIFY_TTL_H * HOUR : RESET_TTL_MIN * 60_000;
  // Only the newest link of a kind per address works.
  await db
    .update(schema.emailTokens)
    .set({ usedAt: new Date() })
    .where(and(eq(schema.emailTokens.email, v.email), eq(schema.emailTokens.kind, v.kind), isNull(schema.emailTokens.usedAt)));
  await db.insert(schema.emailTokens).values({
    kind: v.kind,
    email: v.email,
    tokenHash: sha256(token),
    userId: v.userId ?? null,
    passwordHash: v.passwordHash ?? null,
    name: v.name ?? null,
    expiresAt: new Date(Date.now() + ttl),
    ip: v.ip,
  });
  // Housekeeping: drop week-old rows.
  await db.delete(schema.emailTokens).where(lt(schema.emailTokens.createdAt, new Date(Date.now() - 7 * 24 * HOUR)));
  return token;
}

const loginByEmail = (email: string) => db.query.emailLogins.findFirst({ where: eq(schema.emailLogins.email, email) });
export const emailLoginOf = async (userId: string) =>
  (await db.query.emailLogins.findFirst({ where: eq(schema.emailLogins.userId, userId), columns: { email: true } }))?.email ?? null;

// ---------- Flows ----------
/**
 * Sign-up, or (with `currentUserId`) adding email + password to the logged-in account. Sends a verification link.
 * Same response whether or not the address already has an account.
 */
export async function register(input: { email: string; password: string; name?: string; locale?: Locale }, ip: string, currentUserId?: string) {
  const email = normalizeEmail(input.email);
  checkPassword(input.password);
  if (currentUserId) {
    if (await emailLoginOf(currentUserId)) throw new AuthError(409, "already_linked");
    const owner = await loginByEmail(email);
    if (owner && owner.userId !== currentUserId) throw new AuthError(409, "email_in_use");
  }
  limitEmailSend(email, ip);
  const existing = currentUserId ? null : await loginByEmail(email);
  if (existing) {
    await deliver(templates.alreadyRegistered(email, appLink(input.locale, "/login"), appLink(input.locale, "/forgot-password")));
  } else {
    const token = await issueToken({ kind: "verify", email, userId: currentUserId ?? null, passwordHash: await hashPassword(input.password), name: input.name?.trim().slice(0, 60) || null, ip });
    const url = appLink(input.locale, `/verify-email?token=${token}`);
    await deliver(currentUserId ? templates.link(email, url, VERIFY_TTL_H) : templates.verify(email, url, VERIFY_TTL_H));
  }
  return { ok: true as const, email, expiresIn: VERIFY_TTL_H * 3600 };
}

/** Sends a fresh verification link for the latest pending sign-up / link of this address. Always `{ ok }`. */
export async function resendVerification(rawEmail: string, ip: string, locale?: Locale) {
  const email = normalizeEmail(rawEmail);
  limitEmailSend(email, ip);
  const pending = await db.query.emailTokens.findFirst({
    where: and(eq(schema.emailTokens.email, email), eq(schema.emailTokens.kind, "verify"), gt(schema.emailTokens.createdAt, new Date(Date.now() - 7 * 24 * HOUR))),
    orderBy: desc(schema.emailTokens.createdAt),
  });
  // Nothing pending, or that link was already used for a verified account → nothing to send.
  if (pending && pending.passwordHash && !(pending.usedAt && (await loginByEmail(email)))) {
    const token = await issueToken({ kind: "verify", email, userId: pending.userId, passwordHash: pending.passwordHash, name: pending.name, ip });
    const url = appLink(locale, `/verify-email?token=${token}`);
    await deliver(pending.userId ? templates.link(email, url, VERIFY_TTL_H) : templates.verify(email, url, VERIFY_TTL_H));
  }
  return { ok: true as const };
}

/** Atomically spends a token of `kind`; throws `invalid_token` / `token_expired`. */
async function spendToken(kind: "verify" | "reset", token: string, ip: string) {
  limitTokenCheck(ip);
  if (typeof token !== "string" || token.length < 20 || token.length > 100) throw new AuthError(400, "invalid_token");
  const row = await db.query.emailTokens.findFirst({ where: and(eq(schema.emailTokens.tokenHash, sha256(token)), eq(schema.emailTokens.kind, kind)) });
  if (!row || row.usedAt) throw new AuthError(400, "invalid_token");
  if (row.expiresAt.getTime() < Date.now()) throw new AuthError(400, "token_expired");
  const [spent] = await db
    .update(schema.emailTokens)
    .set({ usedAt: new Date() })
    .where(and(eq(schema.emailTokens.id, row.id), isNull(schema.emailTokens.usedAt)))
    .returning({ id: schema.emailTokens.id });
  if (!spent) throw new AuthError(400, "invalid_token");
  return row;
}

const isUniqueViolation = (e: unknown) => (e as { code?: string })?.code === "23505" || (e as { cause?: { code?: string } })?.cause?.code === "23505";

/** Opens a verification link: creates the account (sign-up) or attaches the login (link). Returns the user to log in. */
export async function verifyEmail(token: string, ip: string): Promise<{ user: DbUser; isNew: boolean; linked: boolean }> {
  const row = await spendToken("verify", token, ip);
  if (!row.passwordHash) throw new AuthError(400, "invalid_token");
  if (row.userId) {
    const user = await db.query.users.findFirst({ where: eq(schema.users.id, row.userId) });
    if (!user) throw new AuthError(400, "invalid_token");
    try {
      await db.insert(schema.emailLogins).values({ userId: user.id, email: row.email, passwordHash: row.passwordHash });
    } catch (e) {
      if (isUniqueViolation(e)) throw new AuthError(409, (await loginByEmail(row.email)) ? "email_in_use" : "already_linked");
      throw e;
    }
    return { user, isNew: false, linked: true };
  }
  if (await loginByEmail(row.email)) throw new AuthError(409, "email_in_use");
  const hint = row.email.split("@")[0].replace(/[^a-z0-9_.]/g, "").slice(0, 20);
  const user = await createUser({ username: await provisionalUsername(hint), name: row.name || "Foydalanuvchi", usernameSet: false, email: row.email });
  try {
    await db.insert(schema.emailLogins).values({ userId: user.id, email: row.email, passwordHash: row.passwordHash });
  } catch (e) {
    await db.delete(schema.users).where(eq(schema.users.id, user.id));
    if (isUniqueViolation(e)) throw new AuthError(409, "email_in_use");
    throw e;
  }
  return { user, isNew: true, linked: false };
}

export async function login(rawEmail: string, password: string, ip: string): Promise<DbUser> {
  const email = normalizeEmail(rawEmail);
  if (typeof password !== "string" || !password || password.length > PASSWORD_MAX) throw new AuthError(401, "invalid_credentials");
  const ipHits = recent(`login:ip:${ip}`, WINDOW_15M);
  const fails = recent(`login:fail:${email}`, WINDOW_15M);
  if (ipHits.length >= LOGIN_PER_IP || fails.length >= LOGIN_FAILS_PER_EMAIL) throw new AuthError(429, "too_many_attempts", { retryAfter: 900 });
  record(`login:ip:${ip}`);
  const row = await loginByEmail(email);
  if (row && (await verifyPassword(row.passwordHash, password))) {
    windows.delete(`login:fail:${email}`);
    const [user] = await db.update(schema.users).set({ lastSeen: new Date() }).where(eq(schema.users.id, row.userId)).returning();
    if (!user || user.role === "bot") throw new AuthError(401, "invalid_credentials");
    return user;
  }
  record(`login:fail:${email}`);
  if (!row) {
    // A pending sign-up with the same password → tell them to verify (only someone who knows the password learns this).
    const pending = await db.query.emailTokens.findFirst({
      where: and(eq(schema.emailTokens.email, email), eq(schema.emailTokens.kind, "verify"), isNull(schema.emailTokens.userId)),
      orderBy: desc(schema.emailTokens.createdAt),
    });
    if (pending?.passwordHash && (await verifyPassword(pending.passwordHash, password))) throw new AuthError(403, "email_not_verified", { email });
    if (!pending) await burn(password);
  }
  throw new AuthError(401, "invalid_credentials");
}

/** Always `{ ok }`; sends a reset link only when the address has an email login. */
export async function forgotPassword(rawEmail: string, ip: string, locale?: Locale) {
  const email = normalizeEmail(rawEmail);
  limitEmailSend(email, ip);
  const row = await loginByEmail(email);
  if (row) {
    const token = await issueToken({ kind: "reset", email, userId: row.userId, ip });
    await deliver(templates.reset(email, appLink(locale, `/reset-password?token=${token}`), RESET_TTL_MIN));
  }
  return { ok: true as const };
}

export async function resetPassword(token: string, password: string, ip: string): Promise<DbUser> {
  checkPassword(password);
  const row = await spendToken("reset", token, ip);
  const login = row.userId ? await db.query.emailLogins.findFirst({ where: eq(schema.emailLogins.userId, row.userId) }) : null;
  if (!login || login.email !== row.email) throw new AuthError(400, "invalid_token");
  await db.update(schema.emailLogins).set({ passwordHash: await hashPassword(password), updatedAt: new Date() }).where(eq(schema.emailLogins.userId, login.userId));
  windows.delete(`login:fail:${login.email}`);
  const user = await db.query.users.findFirst({ where: eq(schema.users.id, login.userId) });
  if (!user) throw new AuthError(400, "invalid_token");
  await mailer.send(templates.passwordChanged(login.email)).catch((e) => console.error("[mail] send failed:", e));
  return user;
}

export async function changePassword(userId: string, currentPassword: string, newPassword: string) {
  const row = await db.query.emailLogins.findFirst({ where: eq(schema.emailLogins.userId, userId) });
  if (!row) throw new AuthError(400, "no_password");
  const fails = recent(`login:fail:${row.email}`, WINDOW_15M);
  if (fails.length >= LOGIN_FAILS_PER_EMAIL) throw new AuthError(429, "too_many_attempts", { retryAfter: 900 });
  if (!(await verifyPassword(row.passwordHash, currentPassword ?? ""))) {
    record(`login:fail:${row.email}`);
    throw new AuthError(400, "wrong_password");
  }
  checkPassword(newPassword);
  await db.update(schema.emailLogins).set({ passwordHash: await hashPassword(newPassword), updatedAt: new Date() }).where(eq(schema.emailLogins.userId, userId));
  await mailer.send(templates.passwordChanged(row.email)).catch((e) => console.error("[mail] send failed:", e));
  return { ok: true as const };
}
