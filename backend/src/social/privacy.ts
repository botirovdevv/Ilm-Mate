// Privacy settings + child-safety rules (PRD §2.4, §5.4). Ilm-Mate's audience includes 13–17 year olds, so:
//  - unknown age counts as a minor (safe default);
//  - minors can never receive messages from strangers, whatever the setting says;
//  - birth year, school and last-seen time are never shown to strangers (see accounts.ts publicUser()).
import { and, eq, inArray, or } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../db/index.js";
import type { DbUser } from "../login/accounts.js";

export const PrivacySchema = z.object({
  /** Who can open my full profile (ratings, history, badges). */
  profile: z.enum(["public", "friends", "private"]),
  /** Who can send me a duel invite in chat. */
  challenge: z.enum(["everyone", "friends", "nobody"]),
  /** Who can send me a friend request. fof = friends of my friends. */
  friendReq: z.enum(["everyone", "fof", "nobody"]),
  /** Show my ratings to others (profile + leaderboard). */
  showRating: z.boolean(),
  /** Take part in weekly XP leagues (hidden from league tables when off). */
  league: z.boolean(),
  /** Adults only: people who aren't my friends may message me. */
  dmStrangers: z.boolean(),
});
export type Privacy = z.infer<typeof PrivacySchema>;

export const DEFAULT_PRIVACY: Privacy = { profile: "public", challenge: "everyone", friendReq: "everyone", showRating: true, league: true, dmStrangers: false };
/**
 * Minors: same defaults (a friend request is harmless on its own — it needs acceptance, and nothing else opens
 * before that), but stranger messages are always off, whatever the stored setting (privacyOf()).
 */
export const MINOR_DEFAULT_PRIVACY: Privacy = { ...DEFAULT_PRIVACY };

export function ageOf(u: Pick<DbUser, "birthYear">, now = new Date()) {
  return u.birthYear ? now.getFullYear() - u.birthYear : null;
}

/** Under 18, or age unknown. */
export function isMinor(u: Pick<DbUser, "birthYear">) {
  const age = ageOf(u);
  return age === null || age < 18;
}

export function privacyOf(u: Pick<DbUser, "privacy" | "birthYear">): Privacy {
  const base = isMinor(u) ? MINOR_DEFAULT_PRIVACY : DEFAULT_PRIVACY;
  const p = { ...base, ...(u.privacy ?? {}) } as Privacy;
  if (isMinor(u)) p.dmStrangers = false;
  return p;
}

const F = schema.friendships;

export async function areFriendsDb(a: string, b: string) {
  const row = await db.query.friendships.findFirst({
    where: and(eq(F.status, "accepted"), or(and(eq(F.requesterId, a), eq(F.addresseeId, b)), and(eq(F.requesterId, b), eq(F.addresseeId, a)))),
  });
  return !!row;
}

async function friendsOf(id: string) {
  const rows = await db
    .select({ a: F.requesterId, b: F.addresseeId })
    .from(F)
    .where(and(eq(F.status, "accepted"), or(eq(F.requesterId, id), eq(F.addresseeId, id))));
  return rows.map((r) => (r.a === id ? r.b : r.a));
}

async function haveMutualFriend(a: string, b: string) {
  const fa = await friendsOf(a);
  if (!fa.length) return false;
  const rows = await db
    .select({ a: F.requesterId })
    .from(F)
    .where(and(eq(F.status, "accepted"), or(and(eq(F.requesterId, b), inArray(F.addresseeId, fa)), and(eq(F.addresseeId, b), inArray(F.requesterId, fa)))))
    .limit(1);
  return rows.length > 0;
}

export async function canViewProfile(viewerId: string | undefined, owner: DbUser) {
  if (viewerId === owner.id) return true;
  const p = privacyOf(owner).profile;
  if (p === "public") return true;
  if (p === "private" || !viewerId) return false;
  return areFriendsDb(viewerId, owner.id);
}

export async function canSendFriendRequest(fromId: string, to: DbUser) {
  const p = privacyOf(to).friendReq;
  if (p === "everyone") return true;
  if (p === "nobody") return false;
  return haveMutualFriend(fromId, to.id);
}

/** Text messages: friends always; strangers only when both are adults and the receiver allows it. */
export async function canMessage(from: DbUser, to: DbUser) {
  if (await areFriendsDb(from.id, to.id)) return true;
  const blocked = await db.query.friendships.findFirst({
    where: and(eq(F.status, "blocked"), or(and(eq(F.requesterId, from.id), eq(F.addresseeId, to.id)), and(eq(F.requesterId, to.id), eq(F.addresseeId, from.id)))),
  });
  if (blocked) return false;
  return !isMinor(from) && privacyOf(to).dmStrangers;
}

export async function canChallenge(fromId: string, to: DbUser) {
  const p = privacyOf(to).challenge;
  if (p === "nobody") return false;
  if (p === "everyone") return true;
  return areFriendsDb(fromId, to.id);
}
