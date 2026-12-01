// Login endpoints (PRD §2.2), mounted at /api/auth. Every method returns the same 30-day JWT as dev-login.
// Response: { token, user, isNew, needsUsername }. A request that already carries a valid Bearer token
// links the new identity to that user instead of creating another account.
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { config, devLoginEnabled, googleClientIds } from "../config.js";
import { db, schema } from "../db/index.js";
import { authOptional, authRequired, signToken } from "../auth.js";
import { AuthError, createUser, loginWithIdentity, selfUser, setUsername, USERNAME_RE, type DbUser } from "../login/accounts.js";
import { verifyTelegramAuth } from "../login/telegram.js";
import { verifyGoogleIdToken } from "../login/google.js";
import { phoneLoginEnabled, requestOtp, verifyOtp } from "../login/otp.js";
import { activeBan } from "../moderation/bans.js";

/** Login of a banned account → 403 `banned` (+ until, reason) instead of a session. */
function notBanned(user: DbUser) {
  const ban = activeBan(user.id);
  if (ban) throw new AuthError(403, "banned", { until: ban.until, reason: ban.reason });
  return user;
}

export const auth = Router();

const wrap = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response) =>
  fn(req, res).catch((e) => {
    if (e instanceof z.ZodError) return res.status(400).json({ error: "invalid_input", issues: e.issues });
    if (e instanceof AuthError) return res.status(e.status).json({ error: e.code, ...e.extra });
    console.error(e);
    res.status(500).json({ error: "internal" });
  });

const session = (user: DbUser, isNew: boolean) => ({
  token: signToken({ id: user.id, username: notBanned(user).username }),
  user: selfUser(user),
  isNew,
  needsUsername: !user.usernameSet,
});

/** Which login methods the server can verify. The frontend also needs its own public env per method. */
auth.get("/providers", (_req, res) =>
  res.json({ telegram: !!config.TELEGRAM_BOT_TOKEN, google: googleClientIds.length > 0, phone: phoneLoginEnabled, dev: devLoginEnabled }),
);

/** Dev/demo login: creates the user if needed. Disabled in production unless ALLOW_DEV_LOGIN=1. */
auth.post(
  "/dev-login",
  wrap(async (req, res) => {
    if (!devLoginEnabled) return res.status(404).json({ error: "not_found" });
    const body = z.object({ username: z.string().regex(/^[a-z0-9_.]{3,20}$/i), name: z.string().min(1).max(60).optional(), region: z.string().optional() }).parse(req.body);
    const username = body.username.toLowerCase();
    let user = await db.query.users.findFirst({ where: eq(schema.users.username, username) });
    if (!user) user = await createUser({ username, name: body.name ?? username, region: body.region, usernameSet: true });
    if (user.role === "bot") return res.status(403).json({ error: "reserved" });
    res.json(session(user, false));
  }),
);

auth.post(
  "/telegram",
  authOptional,
  wrap(async (req, res) => {
    if (!config.TELEGRAM_BOT_TOKEN) return res.status(404).json({ error: "telegram_disabled" });
    const data = z.record(z.string(), z.union([z.string(), z.number()])).parse(req.body);
    const r = verifyTelegramAuth(data, config.TELEGRAM_BOT_TOKEN, config.TELEGRAM_AUTH_MAX_AGE);
    if (!r.ok) return res.status(401).json({ error: `telegram_${r.reason}` });
    const name = [r.user.firstName, r.user.lastName].filter(Boolean).join(" ");
    const { user, isNew } = await loginWithIdentity("telegramId", r.user.id, { name, usernameHint: r.user.username }, req.user?.id);
    res.json(session(user, isNew));
  }),
);

auth.post(
  "/google",
  authOptional,
  wrap(async (req, res) => {
    if (!googleClientIds.length) return res.status(404).json({ error: "google_disabled" });
    const { credential } = z.object({ credential: z.string().min(20).max(5000) }).parse(req.body);
    const g = await verifyGoogleIdToken(credential).catch(() => null);
    if (!g) return res.status(401).json({ error: "google_invalid_token" });
    const hint = g.email?.split("@")[0].replace(/[^a-z0-9_.]/gi, "").slice(0, 20);
    const { user, isNew } = await loginWithIdentity("googleSub", g.sub, { name: g.name ?? hint ?? "Foydalanuvchi", usernameHint: hint, email: g.email }, req.user?.id);
    res.json(session(user, isNew));
  }),
);

auth.post(
  "/phone/request",
  wrap(async (req, res) => {
    if (!phoneLoginEnabled) return res.status(404).json({ error: "phone_disabled" });
    const { phone } = z.object({ phone: z.string().min(9).max(24) }).parse(req.body);
    res.json({ ok: true, ...(await requestOtp(phone, req.ip ?? "?")) });
  }),
);

auth.post(
  "/phone/verify",
  authOptional,
  wrap(async (req, res) => {
    if (!phoneLoginEnabled) return res.status(404).json({ error: "phone_disabled" });
    const body = z.object({ phone: z.string().min(9).max(24), code: z.string() }).parse(req.body);
    const phone = await verifyOtp(body.phone, body.code.trim());
    const { user, isNew } = await loginWithIdentity("phone", phone, { name: "Foydalanuvchi" }, req.user?.id);
    res.json(session(user, isNew));
  }),
);

/** Onboarding: pick a username (required when needsUsername). Returns a fresh token (it carries the username). */
auth.post(
  "/username",
  authRequired,
  wrap(async (req, res) => {
    const body = z.object({ username: z.string(), name: z.string().min(1).max(60).optional() }).parse(req.body);
    const user = await setUsername(req.user!.id, body.username, body.name);
    res.json(session(user, false));
  }),
);

auth.get(
  "/username-available",
  wrap(async (req, res) => {
    const u = String(req.query.username ?? "").toLowerCase();
    if (!USERNAME_RE.test(u) || u.startsWith("bot_") || u.startsWith("user_")) return res.json({ available: false, reason: "invalid" });
    const taken = await db.query.users.findFirst({ where: eq(schema.users.username, u), columns: { id: true } });
    res.json({ available: !taken });
  }),
);
