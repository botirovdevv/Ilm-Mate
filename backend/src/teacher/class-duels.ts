// Teacher-run class duels: the class teacher pairs two students; both open the duel page and send `classduel.ready`;
// when both are waiting the server starts a normal live duel (source "class"). The teacher watches the pairs' live
// scores (GET /classes/:id/matches reads `Duel.snapshot()` of the running duel).
// - Waiting students are kept in memory (like challenge hosts): a student counts as ready only while a socket of
//   theirs is on the waiting screen. Single instance only, same as the matchmaker.
// - A pending pair expires after MATCH_TTL_MS (lazily on reads / ready).
import { and, desc, eq, inArray, lt, or } from "drizzle-orm";
import { db, schema } from "../db/index.js";
import { MODE_CONFIG, type DuelMode } from "../contract/domain.js";
import type { ClassMatchCreatePayload, ClassMatchErrorReason, ClassMatchInfo, ClassMatchSide } from "../contract/events.js";
import { activeDuels, Duel, isBusy, type DuelEndInfo } from "../realtime/duel.js";
import { emitToUser, getIo, isOnline } from "../realtime/hub.js";
import { notify, duelLabel } from "../social/notifications.js";
import { HttpError, ghost, memberIds, teacherAccess, userRefs } from "./teacher.js";

const { classDuels: CD, classes, ratings, users } = schema;
type Row = typeof CD.$inferSelect;

export const MATCH_TTL_MS = 10 * 60_000;
const MAX_PAIRS = 30;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OPEN: Row["status"][] = ["pending", "live"];

/** matchId → students currently on its waiting screen. */
const waiting = new Map<string, Set<string>>();
/** Matches being launched (guards a double start when both readies race). */
const launching = new Set<string>();

async function expireStale() {
  const gone = await db
    .update(CD)
    .set({ status: "expired", endedAt: new Date() })
    .where(and(eq(CD.status, "pending"), lt(CD.expiresAt, new Date())))
    .returning({ id: CD.id });
  for (const g of gone) waiting.delete(g.id);
}

async function toInfo(rows: Row[]): Promise<ClassMatchInfo[]> {
  if (!rows.length) return [];
  const refs = await userRefs(rows.flatMap((r) => [r.aId, r.bId]));
  const cls = await db.select({ id: classes.id, name: classes.name }).from(classes).where(inArray(classes.id, [...new Set(rows.map((r) => r.classId))]));
  const names = new Map(cls.map((c) => [c.id, c.name]));
  return rows.map((r) => {
    const live = r.status === "live" && r.duelId ? activeDuels.get(r.aId) ?? activeDuels.get(r.bId) : undefined;
    const snap = live && live.id === r.duelId ? live.snapshot() : null;
    const side = (userId: string, seat: 0 | 1, final: number | null): ClassMatchSide => {
      const s = snap?.seats.find((x) => x.userId === userId) ?? snap?.seats[seat];
      return {
        user: refs.get(userId) ?? ghost(userId),
        ready: r.status === "pending" && !!waiting.get(r.id)?.has(userId),
        score: s ? s.score : final,
        index: s ? s.index : null,
        done: s ? s.done : r.status === "finished",
      };
    };
    const mode = r.mode as DuelMode;
    return {
      id: r.id,
      classId: r.classId,
      className: names.get(r.classId) ?? "",
      subjectId: r.subjectId,
      mode,
      rated: r.rated,
      status: r.status,
      a: side(r.aId, 0, r.scoreA),
      b: side(r.bId, 1, r.scoreB),
      duelId: r.duelId,
      totalQuestions: snap?.total ?? MODE_CONFIG[mode]?.questions ?? 0,
      winnerId: r.winnerId,
      createdAt: r.createdAt.getTime(),
      expiresAt: r.expiresAt.getTime(),
    };
  });
}

/** Pushes the match to both students and the teacher. */
async function broadcast(row: Row) {
  const [info] = await toInfo([row]);
  for (const id of [row.aId, row.bId, row.teacherId]) emitToUser(id, "classduel.update", info);
}

async function resolveStudent(classId: string, ref: string, students: Set<string>) {
  const r = ref.trim();
  const u = UUID.test(r)
    ? await db.query.users.findFirst({ where: eq(users.id, r), columns: { id: true } })
    : await db.query.users.findFirst({ where: eq(users.username, r.toLowerCase()), columns: { id: true } });
  if (!u || !students.has(u.id)) throw new HttpError(404, "user_not_found", { ref });
  return u.id;
}

/** Teacher creates pairs. `auto` pairs every free student by rating (online students first when ≥ 2 are online). */
export async function createMatches(classId: string, teacherId: string, p: ClassMatchCreatePayload): Promise<ClassMatchInfo[]> {
  const cls = await teacherAccess(classId, teacherId);
  await expireStale();
  const students = new Set(await memberIds(classId));
  const subjectId = p.subjectId ?? cls.subjectId;
  const busyRows = students.size
    ? await db
        .select({ a: CD.aId, b: CD.bId })
        .from(CD)
        .where(and(inArray(CD.status, OPEN), or(inArray(CD.aId, [...students]), inArray(CD.bId, [...students]))))
    : [];
  const taken = new Set(busyRows.flatMap((r) => [r.a, r.b]));

  let pairs: [string, string][] = [];
  if (p.auto) {
    let free = [...students].filter((id) => !taken.has(id));
    const online = free.filter(isOnline);
    if (online.length >= 2) free = online;
    const rows = free.length
      ? await db
          .select({ userId: ratings.userId, rating: ratings.rating })
          .from(ratings)
          .where(and(inArray(ratings.userId, free), eq(ratings.subjectId, subjectId), eq(ratings.mode, p.mode)))
      : [];
    const r = new Map(rows.map((x) => [x.userId, x.rating]));
    free.sort((x, y) => (r.get(y) ?? 1200) - (r.get(x) ?? 1200));
    for (let i = 0; i + 1 < free.length; i += 2) pairs.push([free[i], free[i + 1]]);
  } else {
    for (const pair of p.pairs ?? []) pairs.push([await resolveStudent(classId, pair.a, students), await resolveStudent(classId, pair.b, students)]);
  }
  pairs = pairs.slice(0, MAX_PAIRS);
  if (!pairs.length) throw new HttpError(409, "no_pairs");
  const seen = new Set<string>();
  for (const [a, b] of pairs) {
    if (a === b) throw new HttpError(400, "same_student");
    for (const id of [a, b]) {
      if (taken.has(id) || seen.has(id)) throw new HttpError(409, "student_busy", { userId: id });
      seen.add(id);
    }
  }

  const expiresAt = new Date(Date.now() + MATCH_TTL_MS);
  const rows = await db
    .insert(CD)
    .values(pairs.map(([aId, bId]) => ({ classId, teacherId, aId, bId, subjectId, mode: p.mode, rated: p.rated ?? false, expiresAt })))
    .returning();
  const refs = await userRefs(pairs.flat());
  for (const row of rows) {
    for (const [me, other] of [[row.aId, row.bId], [row.bId, row.aId]] as const) {
      await notify({
        userId: me,
        kind: "class_duel",
        text: `Ustoz sizni ${refs.get(other)?.username ?? "sinfdosh"} bilan ${duelLabel(subjectId, p.mode)} duelga tayinladi`,
        href: `/duel/live?classMatch=${row.id}`,
        actorId: teacherId,
      });
    }
  }
  const out = await toInfo(rows);
  for (const info of out) emitToUser(teacherId, "classduel.update", info);
  return out;
}

/** Teacher: the class's pairs, newest first (pending + live + the last finished ones). */
export async function listMatches(classId: string, userId: string): Promise<ClassMatchInfo[]> {
  await teacherAccess(classId, userId);
  await expireStale();
  const rows = await db.select().from(CD).where(eq(CD.classId, classId)).orderBy(desc(CD.createdAt)).limit(60);
  return toInfo(rows);
}

/** A student or the teacher reads one match (the waiting screen). */
export async function getMatch(matchId: string, userId: string): Promise<ClassMatchInfo> {
  if (!UUID.test(matchId)) throw new HttpError(404, "not_found");
  await expireStale();
  const row = await db.query.classDuels.findFirst({ where: eq(CD.id, matchId) });
  if (!row || ![row.aId, row.bId, row.teacherId].includes(userId)) throw new HttpError(404, "not_found");
  return (await toInfo([row]))[0];
}

export async function cancelMatch(classId: string, matchId: string, userId: string) {
  await teacherAccess(classId, userId);
  const [row] = await db
    .update(CD)
    .set({ status: "cancelled", endedAt: new Date() })
    .where(and(eq(CD.id, matchId), eq(CD.classId, classId), eq(CD.status, "pending")))
    .returning();
  if (!row) throw new HttpError(409, "not_pending");
  waiting.delete(row.id);
  await broadcast(row);
}

function fail(userId: string, matchId: string, reason: ClassMatchErrorReason) {
  emitToUser(userId, "classduel.error", { matchId, reason });
}

/** `classduel.ready` from a student's duel page. Starts the duel when both students are waiting. */
export async function ready(userId: string, matchId: string) {
  if (!UUID.test(matchId)) return fail(userId, matchId, "not_found");
  await expireStale();
  const row = await db.query.classDuels.findFirst({ where: eq(CD.id, matchId) });
  if (!row) return fail(userId, matchId, "not_found");
  if (row.aId !== userId && row.bId !== userId) return fail(userId, matchId, "not_yours");
  if (row.status === "live") {
    const live = activeDuels.get(userId);
    if (live && live.id === row.duelId) return live.resync(userId);
    return fail(userId, matchId, "finished");
  }
  if (row.status !== "pending") return fail(userId, matchId, row.status === "cancelled" ? "cancelled" : row.status === "expired" ? "expired" : "finished");
  if (isBusy(userId)) return fail(userId, matchId, "busy");

  const set = waiting.get(matchId) ?? new Set<string>();
  set.add(userId);
  waiting.set(matchId, set);
  const other = row.aId === userId ? row.bId : row.aId;
  if (!set.has(other) || launching.has(matchId)) return broadcast(row);
  if (isBusy(other)) {
    set.delete(other);
    return broadcast(row);
  }

  launching.add(matchId);
  try {
    const [claimed] = await db.update(CD).set({ status: "live" }).where(and(eq(CD.id, matchId), eq(CD.status, "pending"))).returning();
    if (!claimed) return;
    waiting.delete(matchId);
    const io = getIo();
    if (!io) throw new Error("socket server not ready");
    try {
      const duel = await Duel.launch(io, {
        mode: row.mode as DuelMode,
        subjectId: row.subjectId,
        rated: row.rated,
        source: "class",
        a: row.aId,
        b: row.bId,
        onEnd: (r) => void finish(matchId, r).catch((e) => console.error("class duel finish", e)),
      });
      const [live] = await db.update(CD).set({ duelId: duel.id }).where(eq(CD.id, matchId)).returning();
      await broadcast(live);
    } catch (e) {
      console.error("class duel launch failed", e);
      const [back] = await db.update(CD).set({ status: "pending" }).where(eq(CD.id, matchId)).returning();
      if (back) await broadcast(back);
    }
  } finally {
    launching.delete(matchId);
  }
}

async function finish(matchId: string, r: DuelEndInfo) {
  const [row] = await db
    .update(CD)
    .set({ status: r.aborted ? "aborted" : "finished", scoreA: r.scores[0], scoreB: r.scores[1], winnerId: r.winnerId, endedAt: new Date(), duelId: r.duelId })
    .where(eq(CD.id, matchId))
    .returning();
  if (row) await broadcast(row);
}

/** A student left the waiting screen (queue.leave / last socket gone). */
export function leaveWaiting(userId: string) {
  for (const [id, set] of waiting) {
    if (set.delete(userId)) {
      if (!set.size) waiting.delete(id);
      void db.query.classDuels.findFirst({ where: eq(CD.id, id) }).then((row) => row && broadcast(row)).catch(() => {});
    }
  }
}

