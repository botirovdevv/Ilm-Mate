// Weekly XP leagues (PRD §8.3): skill is the rating, effort is XP. Every XP grant goes through awardXp(),
// which applies the daily cap, adds to `users.xp` and to the player's league row for the current week,
// placing them in a group of their tier on the first XP of the week. The week-end job (closeDueGroups)
// ranks each finished group, moves the top up and the bottom down one tier, and notifies the players.
import { and, asc, desc, eq, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { db, schema } from "../db/index.js";
import { config } from "../config.js";
import type { LeagueHistoryItem, LeagueResult, LeagueRow, LeagueStanding, LeagueZone } from "../contract/events.js";
import { notifyLeagueResult } from "../social/notifications.js";
import { dayKey, weekOf, type LeagueWeek } from "./week.js";

export const LEAGUE_TIERS = ["Bronza", "Kumush", "Oltin", "Safir", "Yoqut", "Zumrad", "Ametist", "Marvarid", "Obsidian", "Olmos"];
export const TOP_TIER = LEAGUE_TIERS.length - 1;
export const tierName = (t: number) => LEAGUE_TIERS[Math.max(0, Math.min(TOP_TIER, t))];

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const { users, leagueGroups, leagueMembers } = schema;

/**
 * Promotion / demotion slots for a group of `n` players in `tier`: 7 up and 5 down in a full group of 30,
 * scaled to the group's size (a lone player goes up; no demotion below 6 players). None up from the top
 * tier, none down from the bottom one.
 */
export function zoneCounts(n: number, tier: number) {
  const promote = tier >= TOP_TIER ? 0 : Math.ceil((n * 7) / 30);
  const demote = tier <= 0 ? 0 : Math.min(Math.floor((n * 5) / 30), Math.max(0, n - promote));
  return { promote, demote };
}
const zoneOf = (rank: number, n: number, z: { promote: number; demote: number }): LeagueZone =>
  rank <= z.promote ? "promote" : rank > n - z.demote ? "demote" : "stay";

/** Atomically takes a seat in an open group of this week + tier with room, or opens a new group. */
async function placeInGroup(tx: Tx, w: LeagueWeek, tier: number): Promise<string> {
  const r = await tx.execute<{ id: string }>(sql`
    update ${leagueGroups} set size = size + 1
    where id = (
      select id from ${leagueGroups}
      where week = ${w.key} and tier = ${tier} and closed_at is null and size < ${config.LEAGUE_GROUP_SIZE}
      order by created_at limit 1 for update skip locked
    )
    returning id`);
  if (r.rows[0]) return r.rows[0].id;
  const [g] = await tx.insert(leagueGroups).values({ week: w.key, tier, size: 1, endsAt: w.end }).returning({ id: leagueGroups.id });
  return g.id;
}

/**
 * Grants XP inside the caller's transaction: daily cap (XP_DAILY_CAP per Tashkent day), `users.xp`, and the
 * weekly league row (group placement on the first XP of the week). Bots get nothing. Returns the XP granted.
 * `at` decides the week/day (defaults to now; tests pass a past date to simulate a finished week).
 */
export async function awardXp(tx: Tx, userId: string, amount: number, at = new Date()): Promise<number> {
  if (amount <= 0) return 0;
  // Locking the user row serializes concurrent grants for one player (group seat + cap stay consistent).
  const [u] = await tx.select({ tier: users.leagueTier, role: users.role, privacy: users.privacy }).from(users).where(eq(users.id, userId)).for("update");
  if (!u || u.role === "bot") return 0;
  // Privacy "Haftalik liga" off: XP still counts on the profile, but the player isn't placed in a league group
  // (the daily cap exists for fair league competition, so it doesn't apply here either).
  if (u.privacy?.league === false) {
    const award = Math.round(amount);
    await tx.update(users).set({ xp: sql`${users.xp} + ${award}` }).where(eq(users.id, userId));
    return award;
  }
  const w = weekOf(at);
  const day = dayKey(at);
  const [m] = await tx.select().from(leagueMembers).where(and(eq(leagueMembers.week, w.key), eq(leagueMembers.userId, userId)));
  const usedToday = m && m.day === day ? m.dayXp : 0;
  const award = Math.min(Math.round(amount), Math.max(0, config.XP_DAILY_CAP - usedToday));
  if (award <= 0) return 0;
  await tx.update(users).set({ xp: sql`${users.xp} + ${award}` }).where(eq(users.id, userId));
  if (m) {
    await tx
      .update(leagueMembers)
      .set({ xp: m.xp + award, day, dayXp: usedToday + award, updatedAt: at })
      .where(and(eq(leagueMembers.week, w.key), eq(leagueMembers.userId, userId)));
  } else {
    const groupId = await placeInGroup(tx, w, u.tier);
    await tx.insert(leagueMembers).values({ week: w.key, userId, groupId, tier: u.tier, xp: award, day, dayXp: award, updatedAt: at });
  }
  return award;
}

/** Convenience wrapper with its own transaction. */
export const grantXp = (userId: string, amount: number, at?: Date) => db.transaction((tx) => awardXp(tx, userId, amount, at));

// ---------------------------------------------------------------- week end

/** Closes one finished group: final ranks, results, new tiers. Returns null if someone else closed it first. */
async function closeGroup(groupId: string, now: Date) {
  const done = await db.transaction(async (tx) => {
    const [g] = await tx
      .update(leagueGroups)
      .set({ closedAt: now })
      .where(and(eq(leagueGroups.id, groupId), isNull(leagueGroups.closedAt)))
      .returning();
    if (!g) return null;
    const members = await tx
      .select()
      .from(leagueMembers)
      .where(eq(leagueMembers.groupId, groupId))
      .orderBy(desc(leagueMembers.xp), asc(leagueMembers.updatedAt), asc(leagueMembers.userId));
    const z = zoneCounts(members.length, g.tier);
    const out: { userId: string; week: string; rank: number; size: number; xp: number; result: LeagueResult; tier: number; newTier: number }[] = [];
    for (const [i, m] of members.entries()) {
      const rank = i + 1;
      const zone = zoneOf(rank, members.length, z);
      const result: LeagueResult = zone === "promote" ? "promoted" : zone === "demote" ? "demoted" : "stayed";
      const newTier = m.tier + (result === "promoted" ? 1 : result === "demoted" ? -1 : 0);
      await tx
        .update(leagueMembers)
        .set({ finalRank: rank, result })
        .where(and(eq(leagueMembers.week, m.week), eq(leagueMembers.userId, m.userId)));
      if (newTier !== m.tier) await tx.update(users).set({ leagueTier: newTier }).where(eq(users.id, m.userId));
      out.push({ userId: m.userId, week: m.week, rank, size: members.length, xp: m.xp, result, tier: m.tier, newTier });
    }
    return out;
  });
  if (!done) return null;
  for (const r of done) {
    await notifyLeagueResult({ userId: r.userId, rank: r.rank, xp: r.xp, result: r.result, tierName: tierName(r.tier), newTierName: tierName(r.newTier) }).catch((e) =>
      console.error("league notification", e),
    );
  }
  return done;
}

/** Closes every group whose week ended before `now`. Idempotent and safe to run on several instances. */
export async function closeDueGroups(now = new Date()) {
  const due = await db
    .select({ id: leagueGroups.id })
    .from(leagueGroups)
    .where(and(isNull(leagueGroups.closedAt), lte(leagueGroups.endsAt, now)))
    .orderBy(asc(leagueGroups.endsAt));
  let groups = 0;
  let players = 0;
  for (const g of due) {
    const r = await closeGroup(g.id, now).catch((e) => (console.error("league close", g.id, e), null));
    if (r) {
      groups++;
      players += r.length;
    }
  }
  return { groups, players };
}

let sweeping = false;
export function startLeagueJobs() {
  const tick = () => {
    if (sweeping) return;
    sweeping = true;
    closeDueGroups()
      .catch((e) => console.error("league sweep", e))
      .finally(() => (sweeping = false));
  };
  tick(); // catch up on weeks that ended while the server was down
  setInterval(tick, config.LEAGUE_SWEEP_MS).unref();
}

// ---------------------------------------------------------------- reads

/** XP earned in the current league week (0 when none). */
export async function weeklyXp(userId: string, now = new Date()) {
  const m = await db.query.leagueMembers.findFirst({ where: and(eq(leagueMembers.week, weekOf(now).key), eq(leagueMembers.userId, userId)), columns: { xp: true } });
  return m?.xp ?? 0;
}

export async function leagueHistory(userId: string, limit = 20): Promise<LeagueHistoryItem[]> {
  const rows = await db
    .select({ m: leagueMembers, size: leagueGroups.size, endsAt: leagueGroups.endsAt })
    .from(leagueMembers)
    .innerJoin(leagueGroups, eq(leagueGroups.id, leagueMembers.groupId))
    .where(and(eq(leagueMembers.userId, userId), isNotNull(leagueMembers.result)))
    .orderBy(desc(leagueGroups.endsAt))
    .limit(limit);
  return rows.map(({ m, size, endsAt }) => {
    const newTier = m.tier + (m.result === "promoted" ? 1 : m.result === "demoted" ? -1 : 0);
    return {
      week: m.week,
      tier: m.tier,
      tierName: tierName(m.tier),
      rank: m.finalRank ?? 0,
      groupSize: size,
      xp: m.xp,
      result: m.result!,
      newTier,
      newTierName: tierName(newTier),
      endedAt: endsAt.getTime(),
    };
  });
}

/** My current week: tier, group table with zones, my rank / XP, today's XP vs the cap, last result. */
export async function leagueStanding(userId: string, now = new Date()): Promise<LeagueStanding> {
  const w = weekOf(now);
  const u = await db.query.users.findFirst({ where: eq(users.id, userId), columns: { leagueTier: true } });
  const m = await db.query.leagueMembers.findFirst({ where: and(eq(leagueMembers.week, w.key), eq(leagueMembers.userId, userId)) });
  const tier = m?.tier ?? u?.leagueTier ?? 0;
  let rows: LeagueRow[] = [];
  let z = zoneCounts(0, tier);
  if (m) {
    const members = await db
      .select({ xp: leagueMembers.xp, id: users.id, username: users.username, name: users.name, avatarColor: users.avatarColor })
      .from(leagueMembers)
      .innerJoin(users, eq(users.id, leagueMembers.userId))
      .where(eq(leagueMembers.groupId, m.groupId))
      .orderBy(desc(leagueMembers.xp), asc(leagueMembers.updatedAt), asc(leagueMembers.userId));
    z = zoneCounts(members.length, tier);
    rows = members.map((r, i) => ({
      rank: i + 1,
      user: { id: r.id, username: r.username, name: r.name, avatarColor: r.avatarColor },
      xp: r.xp,
      zone: zoneOf(i + 1, members.length, z),
      isMe: r.id === userId,
    }));
  }
  const [lastResult] = await leagueHistory(userId, 1);
  return {
    week: w.key,
    startsAt: w.start.getTime(),
    endsAt: w.end.getTime(),
    tier,
    tierName: tierName(tier),
    tiers: LEAGUE_TIERS,
    groupId: m?.groupId ?? null,
    capacity: config.LEAGUE_GROUP_SIZE,
    promoteCount: z.promote,
    demoteCount: z.demote,
    myRank: rows.find((r) => r.isMe)?.rank ?? null,
    myXp: m?.xp ?? 0,
    todayXp: m && m.day === dayKey(now) ? m.dayXp : 0,
    dailyCap: config.XP_DAILY_CAP,
    rows,
    lastResult: lastResult ?? null,
  };
}
