// Profile badges earned on the server (table `user_badges`). So far: `champion` ("Turnir g‘olibi") — 1st place in a
// finished tournament, one row per tournament (awarded by tournaments/engine.ts finish()). The frontend's badge
// catalogue (names, descriptions) stays in the UI; the server only stores who earned what and when.
import { and, count, eq, max } from "drizzle-orm";
import { db, schema } from "../db/index.js";
import type { UserBadge } from "../contract/events.js";

const B = schema.userBadges;
type Tx = Pick<typeof db, "insert">;

export const BADGE_CHAMPION = "champion";

/** Idempotent per (user, code, ref). Returns true when it was new. */
export async function awardBadge(tx: Tx, userId: string, code: string, ref = "") {
  const rows = await tx.insert(B).values({ userId, code, ref }).onConflictDoNothing().returning();
  return rows.length > 0;
}

export async function badgesOf(userId: string): Promise<UserBadge[]> {
  const rows = await db
    .select({ code: B.code, n: count(), last: max(B.awardedAt) })
    .from(B)
    .where(eq(B.userId, userId))
    .groupBy(B.code);
  return rows.map((r) => ({ code: r.code, count: Number(r.n), lastAt: r.last ? new Date(r.last).getTime() : 0 }));
}

export async function hasBadge(userId: string, code: string) {
  return !!(await db.query.userBadges.findFirst({ where: and(eq(B.userId, userId), eq(B.code, code)) }));
}
