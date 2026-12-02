// Users + linked identities (Telegram id, Google sub, phone). First login creates the user and default ratings.
import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, schema } from "../db/index.js";
import { isMinor, privacyOf } from "../social/privacy.js";

export type DbUser = typeof schema.users.$inferSelect;
export type IdentityKind = "telegramId" | "googleSub" | "phone";

export { SUBJECTS } from "../lib/subjects.js";
import { SUBJECTS } from "../lib/subjects.js";
export const MODES = ["bullet", "blitz", "rapid"] as const;
export const COLORS = ["#e3a540", "#9b6bf2", "#6aa6ff", "#f0645b", "#79c04a", "#2bb3a3", "#e0337f", "#c58af9"];
export const USERNAME_RE = /^[a-z0-9_.]{3,20}$/;

export class AuthError extends Error {
  constructor(
    public status: number,
    public code: string,
    public extra: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

/**
 * Fields safe to show to other users. Never: phone / email / identity ids, and — because many users are
 * 13–17 (PRD §5.4) — never birth year, school, last-seen time or privacy settings either.
 * `withLastSeen` is only for friends (presence in friend lists / chat).
 */
export function publicUser(u: DbUser, opts: { withLastSeen?: boolean } = {}) {
  return {
    id: u.id,
    username: u.username,
    name: u.name,
    avatarColor: u.avatarColor,
    region: u.region,
    role: u.role,
    xp: u.xp,
    streak: u.streak,
    leagueTier: u.leagueTier,
    usernameSet: u.usernameSet,
    createdAt: u.createdAt,
    ...(opts.withLastSeen ? { lastSeen: u.lastSeen } : {}),
  };
}

/**
 * The logged-in user's own view: public fields + which login methods are linked.
 * `loginEmail` = the verified email of the email + password login (`email_logins`, see emailLoginOf()), if any.
 */
export function selfUser(u: DbUser, loginEmail: string | null = null) {
  return {
    ...publicUser(u, { withLastSeen: true }),
    school: u.school,
    birthYear: u.birthYear,
    minor: isMinor(u),
    privacy: privacyOf(u),
    needsUsername: !u.usernameSet,
    linked: { telegram: !!u.telegramId, google: !!u.googleSub, phone: u.phone ? maskPhone(u.phone) : null, email: loginEmail ? maskEmail(loginEmail) : null },
  };
}

export function maskEmail(e: string) {
  const [local, domain] = e.split("@");
  return `${local.slice(0, Math.min(2, local.length))}•••@${domain}`;
}

export function maskPhone(p: string) {
  return p.length > 6 ? `${p.slice(0, 4)}•••••${p.slice(-2)}` : p;
}

/** One row per subject × mode at Glicko-2 defaults (1200 / RD 350, provisional). Idempotent. */
export async function createDefaultRatings(userId: string) {
  await db
    .insert(schema.ratings)
    .values(SUBJECTS.flatMap((subjectId) => MODES.map((mode) => ({ userId, subjectId, mode }))))
    .onConflictDoNothing();
}

async function usernameFree(username: string) {
  return !(await db.query.users.findFirst({ where: eq(schema.users.username, username), columns: { id: true } }));
}

/** Temporary unique username until the user picks one; prefers a suggestion (e.g. Telegram @username). */
export async function provisionalUsername(suggestion?: string) {
  const s = suggestion?.toLowerCase();
  if (s && USERNAME_RE.test(s) && !s.startsWith("bot_") && (await usernameFree(s))) return s;
  for (;;) {
    const u = `user_${randomBytes(4).toString("hex")}`;
    if (await usernameFree(u)) return u;
  }
}

export async function createUser(values: { username: string; name: string; usernameSet: boolean; region?: string } & Partial<Record<IdentityKind | "email", string>>) {
  const [user] = await db
    .insert(schema.users)
    .values({ ...values, avatarColor: COLORS[values.username.length % COLORS.length] })
    .returning();
  await createDefaultRatings(user.id);
  return user;
}

const isUniqueViolation = (e: unknown) => (e as { code?: string; cause?: { code?: string } })?.code === "23505" || (e as { cause?: { code?: string } })?.cause?.code === "23505";

/**
 * Log in by an external identity. If `currentUserId` is given (request carried a valid JWT) the identity is
 * linked to that user instead of creating a new one.
 */
export async function loginWithIdentity(
  kind: IdentityKind,
  value: string,
  profile: { name: string; usernameHint?: string; email?: string },
  currentUserId?: string,
): Promise<{ user: DbUser; isNew: boolean }> {
  const col = schema.users[kind];
  const owner = await db.query.users.findFirst({ where: eq(col, value) });
  if (owner) {
    if (currentUserId && owner.id !== currentUserId) throw new AuthError(409, "identity_in_use");
    if (owner.role === "bot") throw new AuthError(403, "reserved");
    const [u] = await db.update(schema.users).set({ lastSeen: new Date() }).where(eq(schema.users.id, owner.id)).returning();
    return { user: u, isNew: false };
  }
  if (currentUserId) {
    const me = await db.query.users.findFirst({ where: eq(schema.users.id, currentUserId) });
    if (!me) throw new AuthError(401, "unauthorized");
    if (me[kind]) throw new AuthError(409, "already_linked");
    const [u] = await db.update(schema.users).set({ [kind]: value, lastSeen: new Date() }).where(eq(schema.users.id, me.id)).returning();
    return { user: u, isNew: false };
  }
  try {
    const user = await createUser({
      username: await provisionalUsername(profile.usernameHint),
      name: profile.name.slice(0, 60),
      usernameSet: false,
      email: profile.email,
      [kind]: value,
    });
    return { user, isNew: true };
  } catch (e) {
    // Concurrent first logins with the same identity (or username race): retry once as an existing user.
    if (!isUniqueViolation(e)) throw e;
    const again = await db.query.users.findFirst({ where: eq(col, value) });
    if (!again) throw e;
    return { user: again, isNew: false };
  }
}

/** Onboarding: the user picks their permanent username (and optionally display name). */
export async function setUsername(userId: string, username: string, name?: string) {
  const u = username.toLowerCase();
  if (!USERNAME_RE.test(u) || u.startsWith("bot_") || u.startsWith("user_")) throw new AuthError(400, "invalid_username");
  const me = await db.query.users.findFirst({ where: eq(schema.users.id, userId) });
  if (!me) throw new AuthError(401, "unauthorized");
  if (me.username !== u && !(await usernameFree(u))) throw new AuthError(409, "username_taken");
  try {
    const [row] = await db
      .update(schema.users)
      .set({ username: u, usernameSet: true, ...(name ? { name: name.slice(0, 60) } : {}) })
      .where(eq(schema.users.id, userId))
      .returning();
    return row;
  } catch (e) {
    if (isUniqueViolation(e)) throw new AuthError(409, "username_taken");
    throw e;
  }
}
