// Daily (async) duels. Both players answer the same question set on their own schedule, each before
// their own deadline (DAILY_TURN_HOURS after joining). The server is authoritative as in live duels:
// it serves one question at a time, runs the per-question timer from `served_at`, scores answers with
// the live-duel rules (rapid-style points ± "Ishonchim komil") and decides the winner with the same
// winner rules + Glicko-2 + XP + anti-cheat. State lives in Postgres (`duels` mode 'daily' + `daily_seats`),
// so nothing is lost on restart; an interval job (startDailyJobs) settles overdue turns.
import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import { db, schema } from "../db/index.js";
import { config } from "../config.js";
import { MODE_CONFIG, type PlayerSummary } from "../contract/domain.js";
import type {
  AnswerSubmitPayload,
  DailyAnswerResponse,
  DailyDuelInfo,
  DailyNextResponse,
  DuelOutcome,
} from "../contract/events.js";
import { getRating, pickBot, pickQuestions, playerSummary, toPublic, type DbQuestion } from "../realtime/data.js";
import { decideOutcome, flipOutcome, scoreAnswer, xpFor } from "../realtime/duel.js";
import { assessPlayer } from "../realtime/anticheat.js";
import { rateDuel } from "../rating/glicko.js";
import { awardXp } from "../leagues/leagues.js";
import { notifyDailyTurn, notifyDuelResult } from "../social/notifications.js";

export const DAILY_MODE = "daily" as const;
const CFG = MODE_CONFIG.daily; // 10 questions × 90 s
const WINDOW_MS = CFG.secondsPerQuestion * 1000;
/** Network allowance after a question's deadline (REST round trip). */
const GRACE_MS = 1500;
const CONFIDENCE_PER_DUEL = 2;
/** Max open daily duels per user (PRD: async games are cheap, but keep lists sane). */
export const MAX_ACTIVE_DAILY = 30;
const turnMs = () => config.DAILY_TURN_HOURS * 3_600_000;
const seekBotMs = () => config.DAILY_SEEK_BOT_HOURS * 3_600_000;
const remindMs = () => config.DAILY_REMIND_HOURS * 3_600_000;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type SeatRow = typeof schema.dailySeats.$inferSelect;
type DuelRow = typeof schema.duels.$inferSelect;
const { duels, dailySeats, duelAnswers, duelQuestions, questions, users } = schema;

export class DailyError extends Error {
  constructor(
    public status: number,
    public code: string,
    /** Extra fields for the JSON error body (e.g. `retryAt`). */
    public extra?: Record<string, unknown>,
  ) {
    super(code);
  }
}

const expected = (a: number, b: number) => 1 / (1 + 10 ** ((b - a) / 400));
const isCorrectAnswer = (q: DbQuestion, answer: string[] | null) =>
  !!answer && answer.length === q.correctAnswer.length && answer.every((x) => q.correctAnswer.includes(x));

async function duelQuestionList(duelId: string, tx: Tx | typeof db = db): Promise<DbQuestion[]> {
  const rows = await tx
    .select({ q: questions })
    .from(duelQuestions)
    .innerJoin(questions, eq(questions.id, duelQuestions.questionId))
    .where(eq(duelQuestions.duelId, duelId))
    .orderBy(asc(duelQuestions.order));
  return rows.map((r) => r.q);
}

const lockDuel = async (tx: Tx, duelId: string) =>
  (await tx.select().from(duels).where(and(eq(duels.id, duelId), eq(duels.mode, DAILY_MODE))).for("update"))[0] as DuelRow | undefined;
const lockSeats = (tx: Tx, duelId: string) => tx.select().from(dailySeats).where(eq(dailySeats.duelId, duelId)).orderBy(asc(dailySeats.seat)).for("update");
const isOpen = (d: DuelRow) => d.status === "waiting" || d.status === "active";

// ---------------------------------------------------------------- create / join

async function activeCount(userId: string) {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(dailySeats)
    .innerJoin(duels, eq(duels.id, dailySeats.duelId))
    .where(and(eq(dailySeats.userId, userId), inArray(duels.status, ["waiting", "active"])));
  return r?.n ?? 0;
}

/** Bots get a daily rating near the human they face (PRD §4.1.6), like live bot games. */
async function setBotRating(botId: string, subjectId: string, near: number) {
  const rating = Math.round(near + (Math.random() * 120 - 60));
  await db
    .insert(schema.ratings)
    .values({ userId: botId, subjectId, mode: DAILY_MODE, rating, rd: 80, peak: rating })
    .onConflictDoUpdate({ target: [schema.ratings.userId, schema.ratings.subjectId, schema.ratings.mode], set: { rating } });
}

async function insertDuel(o: { subjectId: string; rated: boolean; source: "quick" | "friend" | "bot"; seats: [string, string | null]; humans: string[] }) {
  const rs = await Promise.all(o.humans.map((id) => getRating(id, o.subjectId, DAILY_MODE)));
  const avg = rs.reduce((s, r) => s + r.rating, 0) / Math.max(1, rs.length);
  const qs = await pickQuestions(o.subjectId, avg, CFG.questions, o.humans);
  // Small banks (seed) give fewer than 10; the set is whatever was picked, like live duels.
  if (!qs.length) throw new DailyError(409, "no_questions");
  const now = new Date();
  const deadline = new Date(now.getTime() + turnMs());
  return db.transaction(async (tx) => {
    const [d] = await tx
      .insert(duels)
      .values({ mode: DAILY_MODE, subjectId: o.subjectId, rated: o.rated, source: o.source, status: o.seats[1] ? "active" : "waiting", startedAt: now })
      .returning({ id: duels.id });
    await tx.insert(duelQuestions).values(qs.map((q, order) => ({ duelId: d.id, questionId: q.id, order })));
    await tx.insert(dailySeats).values(
      o.seats.map((userId, seat) => ({ duelId: d.id, seat, userId, joinedAt: userId ? now : null, deadline: userId ? deadline : null, confidenceLeft: CONFIDENCE_PER_DUEL })),
    );
    return d.id;
  });
}

/** Creates a daily duel vs a username, or joins / opens a random seek. Returns the creator's view. */
export async function createDaily(userId: string, o: { subjectId: string; opponent?: string; rated: boolean }): Promise<DailyDuelInfo> {
  if ((await activeCount(userId)) >= MAX_ACTIVE_DAILY) throw new DailyError(429, "too_many_daily");
  if (o.opponent) {
    const opp = await db.query.users.findFirst({ where: eq(users.username, o.opponent.trim().toLowerCase()) });
    if (!opp) throw new DailyError(404, "user_not_found");
    if (opp.id === userId) throw new DailyError(400, "own");
    const isBot = opp.role === "bot";
    if (!isBot && (await activeCount(opp.id)) >= MAX_ACTIVE_DAILY) throw new DailyError(409, "opponent_busy");
    if (isBot) await setBotRating(opp.id, o.subjectId, (await getRating(userId, o.subjectId, DAILY_MODE)).rating);
    const id = await insertDuel({
      subjectId: o.subjectId,
      rated: o.rated && !isBot, // bot duels are never rated (CLAUDE.md rule 4)
      source: isBot ? "bot" : "friend",
      seats: [userId, opp.id],
      humans: isBot ? [userId] : [userId, opp.id],
    });
    if (isBot) await playBotSeat(id, 1);
    else await notifyTurn(opp.id, userId, o.subjectId, "created");
    return (await dailyInfo(id, userId))!;
  }
  const joined = await joinSeek(userId, o.subjectId, o.rated);
  if (joined) return (await dailyInfo(joined, userId))!;
  const id = await insertDuel({ subjectId: o.subjectId, rated: o.rated, source: "quick", seats: [userId, null], humans: [userId] });
  return (await dailyInfo(id, userId))!;
}

/** Random matching: claims the oldest open seek of the same subject/rated within ±400 rating. */
async function joinSeek(userId: string, subjectId: string, rated: boolean): Promise<string | null> {
  const mine = await getRating(userId, subjectId, DAILY_MODE);
  const seeks = await db
    .select({ duelId: duels.id, creatorId: dailySeats.userId })
    .from(duels)
    .innerJoin(dailySeats, and(eq(dailySeats.duelId, duels.id), eq(dailySeats.seat, 0)))
    .where(and(eq(duels.mode, DAILY_MODE), eq(duels.status, "waiting"), eq(duels.subjectId, subjectId), eq(duels.rated, rated), ne(dailySeats.userId, userId)))
    .orderBy(asc(duels.startedAt))
    .limit(20);
  for (const s of seeks) {
    const theirs = await getRating(s.creatorId!, subjectId, DAILY_MODE);
    if (Math.abs(theirs.rating - mine.rating) > 400) continue;
    const ok = await db.transaction(async (tx) => {
      const d = await lockDuel(tx, s.duelId);
      if (!d || d.status !== "waiting") return false;
      const now = new Date();
      const [claimed] = await tx
        .update(dailySeats)
        .set({ userId, joinedAt: now, deadline: new Date(now.getTime() + turnMs()) })
        .where(and(eq(dailySeats.duelId, s.duelId), eq(dailySeats.seat, 1), isNull(dailySeats.userId)))
        .returning();
      if (!claimed) return false;
      await tx.update(duels).set({ status: "active" }).where(eq(duels.id, s.duelId));
      return true;
    });
    if (ok) {
      await settle(s.duelId); // the creator may already be done and overdue cases resolve here
      // The creator still has questions to play → tell them an opponent arrived.
      const info = await dailyInfo(s.duelId, s.creatorId!);
      if (info?.turn === "me") await notifyTurn(s.creatorId!, userId, subjectId, "joined");
      return s.duelId;
    }
  }
  return null;
}

/** A seek nobody joined in time gets a bot opponent (unrated), like the live matchmaker's fallback. */
async function attachBot(duelId: string) {
  const seat0 = await db.query.dailySeats.findFirst({ where: and(eq(dailySeats.duelId, duelId), eq(dailySeats.seat, 0)) });
  const duel = await db.query.duels.findFirst({ where: eq(duels.id, duelId) });
  if (!seat0?.userId || !duel || duel.status !== "waiting") return;
  const near = (await getRating(seat0.userId, duel.subjectId, DAILY_MODE)).rating;
  const bot = await pickBot(duel.subjectId, DAILY_MODE, near);
  const ok = await db.transaction(async (tx) => {
    const d = await lockDuel(tx, duelId);
    if (!d || d.status !== "waiting") return false;
    const now = new Date();
    const [claimed] = await tx
      .update(dailySeats)
      .set({ userId: bot.id, joinedAt: now, deadline: new Date(now.getTime() + turnMs()) })
      .where(and(eq(dailySeats.duelId, duelId), eq(dailySeats.seat, 1), isNull(dailySeats.userId)))
      .returning();
    if (!claimed) return false;
    await tx.update(duels).set({ status: "active", rated: false, source: "bot" }).where(eq(duels.id, duelId));
    return true;
  });
  if (!ok) return;
  await playBotSeat(duelId, 1);
  if ((await dailyInfo(duelId, seat0.userId))?.turn === "me") await notifyTurn(seat0.userId, bot.id, duel.subjectId, "joined");
}

/** The bot plays its whole set at once with the live bot's accuracy/speed model. */
async function playBotSeat(duelId: string, seat: number) {
  const qs = await duelQuestionList(duelId);
  await db.transaction(async (tx) => {
    const d = await lockDuel(tx, duelId);
    const [st] = (await lockSeats(tx, duelId)).filter((s) => s.seat === seat);
    if (!d || !isOpen(d) || !st?.userId || st.finishedAt) return;
    const rating = (await getRating(st.userId, d.subjectId, DAILY_MODE)).rating;
    let score = 0;
    let correctTimeMs = 0;
    const rows = qs.map((q) => {
      const p = Math.min(0.92, Math.max(0.25, expected(rating, q.difficultyRating) + 0.08));
      const correct = Math.random() < p;
      const wrong = q.options.filter((o) => !q.correctAnswer.includes(o.id));
      const answer = [correct || !wrong.length ? q.correctAnswer[0] : wrong[Math.floor(Math.random() * wrong.length)].id];
      const timeMs = Math.round(Math.min(WINDOW_MS - 800, (0.15 + Math.random() * 0.35) * q.avgTimeSec * 1000));
      const isCorrect = isCorrectAnswer(q, answer);
      const points = scoreAnswer(DAILY_MODE, isCorrect, timeMs, WINDOW_MS, false);
      score += points;
      if (isCorrect) correctTimeMs += timeMs;
      return { duelId, userId: st.userId!, questionId: q.id, answer, isCorrect, timeMs, confident: false, points };
    });
    if (rows.length) await tx.insert(duelAnswers).values(rows).onConflictDoNothing();
    await tx
      .update(dailySeats)
      .set({ answered: qs.length, score, correctTimeMs, servedAt: null, finishedAt: new Date() })
      .where(and(eq(dailySeats.duelId, duelId), eq(dailySeats.seat, seat)));
  });
  await settle(duelId);
}

// ---------------------------------------------------------------- notifications

/** `daily_turn` notification to `to` about `fromId`; never fails the request that triggered it. */
async function notifyTurn(to: string, fromId: string, subjectId: string, why: Parameters<typeof notifyDailyTurn>[3]) {
  try {
    const from = await db.query.users.findFirst({ where: eq(users.id, fromId), columns: { id: true, username: true } });
    if (from) await notifyDailyTurn(to, from, subjectId, why);
  } catch (e) {
    console.error("daily_turn notification", e);
  }
}

/** I just finished my set: if the duel is still on and the opponent hasn't played everything, it's their turn. */
async function afterSetDone(duelId: string, userId: string) {
  const d = await db.query.duels.findFirst({ where: eq(duels.id, duelId) });
  if (!d || d.status !== "active") return;
  const seats = await db.select().from(dailySeats).where(eq(dailySeats.duelId, duelId));
  const other = seats.find((s) => s.userId && s.userId !== userId);
  if (other?.userId && !other.finishedAt) await notifyTurn(other.userId, userId, d.subjectId, "finished");
}

/**
 * "Remind" (bell): I've finished, the opponent hasn't. Once per DAILY_REMIND_HOURS per duel, claimed
 * atomically on the opponent's seat. Errors: 404 not_found, 409 not_waiting (not my finished / their open turn),
 * 409 bot, 429 too_soon (+ retryAt).
 */
export async function remindDaily(userId: string, duelId: string): Promise<DailyDuelInfo> {
  const info = await dailyInfo(duelId, userId);
  if (!info) throw new DailyError(404, "not_found");
  if (info.turn !== "opponent" || !info.opponent) throw new DailyError(409, "not_waiting");
  if (info.opponent.isBot) throw new DailyError(409, "bot");
  const cutoff = new Date(Date.now() - remindMs());
  const [claimed] = await db
    .update(dailySeats)
    .set({ remindedAt: new Date() })
    .where(
      and(
        eq(dailySeats.duelId, duelId),
        eq(dailySeats.userId, info.opponent.id),
        isNull(dailySeats.finishedAt),
        or(isNull(dailySeats.remindedAt), lt(dailySeats.remindedAt, cutoff)),
      ),
    )
    .returning();
  if (!claimed) {
    const again = await dailyInfo(duelId, userId);
    throw new DailyError(429, "too_soon", { retryAt: again?.remindAt ?? null });
  }
  await notifyTurn(info.opponent.id, userId, info.subjectId, "remind");
  return (await dailyInfo(duelId, userId))!;
}

// ---------------------------------------------------------------- play

async function mySeat(tx: Tx, duelId: string, userId: string) {
  const seats = await lockSeats(tx, duelId);
  const me = seats.find((s) => s.userId === userId);
  if (!me) throw new DailyError(404, "not_found");
  return me;
}

/** Closes the open question of a seat (answer = null → timeout) and records the answer row. */
async function closeQuestion(tx: Tx, seat: SeatRow, q: DbQuestion, total: number, a: { answer: string[]; confident: boolean; at: number } | null) {
  const servedAt = seat.servedAt!.getTime();
  const timeMs = a ? Math.max(0, Math.min(WINDOW_MS, a.at - servedAt)) : WINDOW_MS;
  const isCorrect = !!a && isCorrectAnswer(q, a.answer);
  const confident = !!a?.confident && seat.confidenceLeft > 0;
  const points = scoreAnswer(DAILY_MODE, isCorrect, timeMs, WINDOW_MS, confident);
  await tx
    .insert(duelAnswers)
    .values({ duelId: seat.duelId, userId: seat.userId!, questionId: q.id, answer: a?.answer ?? null, isCorrect, timeMs, confident, points })
    .onConflictDoNothing();
  const answered = seat.answered + 1;
  const [row] = await tx
    .update(dailySeats)
    .set({
      answered,
      servedAt: null,
      score: seat.score + points,
      correctTimeMs: seat.correctTimeMs + (isCorrect ? timeMs : 0),
      confidenceLeft: seat.confidenceLeft - (confident ? 1 : 0),
      finishedAt: answered >= total ? new Date() : null,
    })
    .where(and(eq(dailySeats.duelId, seat.duelId), eq(dailySeats.seat, seat.seat)))
    .returning();
  return row;
}

/**
 * Serves the player's open question (again, on refresh) or opens the next one. An open question whose
 * timer ran out is recorded as a timeout first — leaving the page doesn't stop the clock.
 */
export async function nextQuestion(userId: string, duelId: string): Promise<DailyNextResponse> {
  await settleIfOverdue(duelId);
  const qs = await duelQuestionList(duelId);
  let finishedNow = false; // the last question just timed out → my set is done
  const res = await db.transaction(async (tx) => {
    const d = await lockDuel(tx, duelId);
    if (!d) throw new DailyError(404, "not_found");
    let seat = await mySeat(tx, duelId, userId);
    if (!isOpen(d) || seat.finishedAt) return null;
    const now = Date.now();
    if (seat.servedAt && now > seat.servedAt.getTime() + WINDOW_MS + GRACE_MS) {
      seat = await closeQuestion(tx, seat, qs[seat.answered], qs.length, null);
      if (seat.finishedAt) {
        finishedNow = true;
        return null;
      }
    }
    if (!seat.servedAt) {
      if (seat.deadline && now > seat.deadline.getTime()) return null; // turn over; settle() handles it
      [seat] = await tx
        .update(dailySeats)
        .set({ servedAt: new Date(now) })
        .where(and(eq(dailySeats.duelId, duelId), eq(dailySeats.seat, seat.seat)))
        .returning();
    }
    const q = qs[seat.answered];
    return {
      done: false as const,
      total: qs.length,
      confidenceLeft: seat.confidenceLeft,
      index: seat.answered,
      question: toPublic(q),
      deadline: seat.servedAt!.getTime() + WINDOW_MS,
      serverNow: Date.now(),
    };
  });
  if (res) return res;
  await settle(duelId);
  if (finishedNow) await afterSetDone(duelId, userId);
  return { done: true, duel: (await dailyInfo(duelId, userId))! };
}

export async function submitAnswer(userId: string, duelId: string, p: AnswerSubmitPayload): Promise<DailyAnswerResponse> {
  const at = Date.now();
  const qs = await duelQuestionList(duelId);
  const r = await db.transaction(async (tx) => {
    const d = await lockDuel(tx, duelId);
    if (!d) throw new DailyError(404, "not_found");
    const seat = await mySeat(tx, duelId, userId);
    if (!isOpen(d) || seat.finishedAt) throw new DailyError(409, "finished");
    if (!seat.servedAt) throw new DailyError(409, "no_open_question");
    const q = qs[seat.answered];
    if (q.id !== p.questionId) throw new DailyError(409, "wrong_question");
    const late = at > seat.servedAt.getTime() + WINDOW_MS + GRACE_MS;
    const row = await closeQuestion(tx, seat, q, qs.length, late ? null : { answer: p.answer, confident: p.confident, at });
    return { index: seat.answered, late, done: !!row.finishedAt };
  });
  if (r.done) {
    await settle(duelId);
    await afterSetDone(duelId, userId);
  }
  return { ...r, duel: (await dailyInfo(duelId, userId))! };
}

/** Tab switch / app backgrounded while a question is open (anti-cheat signal, PRD §4.11). */
export async function focusLost(userId: string, duelId: string) {
  await db
    .update(dailySeats)
    .set({ tabSwitches: sql`${dailySeats.tabSwitches} + 1` })
    .where(and(eq(dailySeats.duelId, duelId), eq(dailySeats.userId, userId), isNotNull(dailySeats.servedAt)));
}

/**
 * Resign. Before playing a single question it is a decline (duel aborted, no rating change);
 * after that it is a loss, decided at once.
 */
export async function resignDaily(userId: string, duelId: string): Promise<DailyDuelInfo> {
  const r = await db.transaction(async (tx) => {
    const d = await lockDuel(tx, duelId);
    if (!d) throw new DailyError(404, "not_found");
    const seat = await mySeat(tx, duelId, userId);
    if (!isOpen(d)) throw new DailyError(409, "finished");
    if (d.status === "waiting" || (seat.answered === 0 && !seat.servedAt)) {
      await tx.update(duels).set({ status: "aborted", reason: "declined", endedAt: new Date() }).where(eq(duels.id, duelId));
      return null;
    }
    return seat.seat;
  });
  if (r !== null) await settle(duelId, r);
  return (await dailyInfo(duelId, userId))!;
}

// ---------------------------------------------------------------- settle

/** Settles the duel if a seat's turn deadline has passed (lazy path for reads; the job does the rest). */
export async function settleIfOverdue(duelId: string) {
  const overdue = await db
    .select({ seat: dailySeats.seat })
    .from(dailySeats)
    .where(and(eq(dailySeats.duelId, duelId), isNotNull(dailySeats.userId), isNull(dailySeats.finishedAt), lt(dailySeats.deadline, new Date())))
    .limit(1);
  if (overdue.length) await settle(duelId);
}

/**
 * Finalizes overdue seats and, when both seats are done (or one resigned), decides the duel:
 * - both let the deadline pass without playing → aborted ("expired"), nothing rated;
 * - one never played → the other wins by "timeout";
 * - otherwise the live-duel winner rules on score / time on correct answers ("completed").
 * Unplayed questions of a late seat simply score 0. Idempotent; safe to call concurrently.
 */
export async function settle(duelId: string, resignedSeat?: number) {
  const qs = await duelQuestionList(duelId);
  const result = await db.transaction(async (tx) => {
    const d = await lockDuel(tx, duelId);
    if (!d || !isOpen(d)) return;
    const seats = await lockSeats(tx, duelId);
    const now = new Date();
    for (const s of seats) {
      if (!s.userId || s.finishedAt || !s.deadline || s.deadline > now) continue;
      const forfeited = s.answered === 0 && !s.servedAt;
      const [row] = await tx
        .update(dailySeats)
        .set({ finishedAt: now, servedAt: null, forfeited })
        .where(and(eq(dailySeats.duelId, duelId), eq(dailySeats.seat, s.seat)))
        .returning();
      Object.assign(s, row);
    }
    const [A, B] = seats;
    if (d.status === "waiting") {
      // No opponent yet: a creator who never played lets the seek expire; otherwise keep waiting (bot fallback later).
      if (A.forfeited) await tx.update(duels).set({ status: "aborted", reason: "expired", endedAt: now }).where(eq(duels.id, duelId));
      return;
    }
    if (resignedSeat === undefined && !(A.finishedAt && B.finishedAt)) return;
    if (A.forfeited && B.forfeited) {
      await tx.update(duels).set({ status: "aborted", reason: "expired", endedAt: now }).where(eq(duels.id, duelId));
      return;
    }
    let outcomeA: DuelOutcome;
    let reason: "completed" | "resign" | "timeout";
    if (resignedSeat !== undefined) [outcomeA, reason] = [resignedSeat === 0 ? "loss" : "win", "resign"];
    else if (A.forfeited || B.forfeited) [outcomeA, reason] = [A.forfeited ? "loss" : "win", "timeout"];
    else [outcomeA, reason] = [decideOutcome(A, B), "completed"];
    return persistResult(tx, d, [A, B], outcomeA, reason, qs);
  });
  if (result) await notifySettled(result);
}

/** "Duel finished" for both humans (→ Result page). Never stored as read: daily results arrive while away. */
async function notifySettled(r: { duel: DuelRow; ids: string[]; outcomes: DuelOutcome[]; deltas: (number | null)[] }) {
  const summaries = await Promise.all(r.ids.map((id) => summaryOf(id, r.duel.subjectId)));
  for (const i of [0, 1]) {
    if (summaries[i].isBot) continue;
    await notifyDuelResult({
      userId: r.ids[i],
      opponent: summaries[1 - i],
      duelId: r.duel.id,
      subjectId: r.duel.subjectId,
      mode: DAILY_MODE,
      outcome: r.outcomes[i],
      delta: r.deltas[i],
      seenLive: false,
    }).catch((e) => console.error("daily duel_result notification", e));
  }
}

/** Same persistence as Duel.finish(): duel_players, Glicko-2 + history (rated humans), XP, question counters, anti-cheat. */
async function persistResult(tx: Tx, d: DuelRow, seats: SeatRow[], outcomeA: DuelOutcome, reason: string, qs: DbQuestion[]) {
  const ids = seats.map((s) => s.userId!);
  const us = await tx.select().from(users).where(inArray(users.id, ids));
  const isBot = ids.map((id) => us.find((u) => u.id === id)?.role === "bot");
  const [ra, rb] = await Promise.all(ids.map((id) => getRating(id, d.subjectId, DAILY_MODE)));
  const ratedForReal = d.rated && !isBot[0] && !isBot[1];
  const scoreA = outcomeA === "win" ? 1 : outcomeA === "draw" ? 0.5 : 0;
  const [na, nb] = ratedForReal ? rateDuel(ra, rb, scoreA) : [ra, rb];
  const outcomes = [outcomeA, flipOutcome(outcomeA)];
  const answers = await tx.select().from(duelAnswers).where(eq(duelAnswers.duelId, d.id));
  const winnerId = outcomeA === "win" ? ids[0] : outcomeA === "loss" ? ids[1] : null;

  await tx.update(duels).set({ status: "finished", endedAt: new Date(), winnerId, reason }).where(eq(duels.id, d.id));
  for (const i of [0, 1]) {
    const s = seats[i];
    const before = i === 0 ? ra : rb;
    const after = i === 0 ? na : nb;
    const mine = answers.filter((a) => a.userId === ids[i]);
    const integrity = assessPlayer({
      rating: before.rating,
      tabSwitches: s.tabSwitches,
      isBot: isBot[i],
      questions: qs,
      answers: mine.map((a) => ({ questionId: a.questionId, isCorrect: a.isCorrect, timeMs: a.timeMs, answered: a.answer !== null })),
    });
    // XP through the league ledger (daily cap + weekly league row); bots get none.
    const xp = isBot[i] ? 0 : await awardXp(tx, ids[i], xpFor(outcomes[i]));
    await tx.insert(schema.duelPlayers).values({
      duelId: d.id,
      userId: ids[i],
      seat: i,
      score: s.score,
      totalTimeMs: s.correctTimeMs,
      ratingBefore: before.rating,
      ratingAfter: after.rating,
      outcome: outcomes[i],
      tabSwitches: s.tabSwitches,
      suspicious: integrity.suspicious,
      suspicionReasons: integrity.reasons,
      xp,
    });
    for (const a of mine) {
      await tx
        .update(questions)
        .set({ timesAnswered: sql`${questions.timesAnswered} + 1`, timesCorrect: sql`${questions.timesCorrect} + ${a.isCorrect ? 1 : 0}` })
        .where(eq(questions.id, a.questionId));
    }
    if (isBot[i]) continue;
    if (ratedForReal) {
      const o = outcomes[i];
      await tx
        .update(schema.ratings)
        .set({
          rating: after.rating,
          rd: after.rd,
          vol: after.vol,
          games: sql`${schema.ratings.games} + 1`,
          wins: sql`${schema.ratings.wins} + ${o === "win" ? 1 : 0}`,
          losses: sql`${schema.ratings.losses} + ${o === "loss" ? 1 : 0}`,
          draws: sql`${schema.ratings.draws} + ${o === "draw" ? 1 : 0}`,
          peak: sql`greatest(${schema.ratings.peak}, ${after.rating})`,
          updatedAt: new Date(),
        })
        .where(and(eq(schema.ratings.userId, ids[i]), eq(schema.ratings.subjectId, d.subjectId), eq(schema.ratings.mode, DAILY_MODE)));
      await tx.insert(schema.ratingHistory).values({ userId: ids[i], subjectId: d.subjectId, mode: DAILY_MODE, rating: after.rating, duelId: d.id });
    }
  }
  const delta = (b: { rating: number }, a: { rating: number }) => (ratedForReal ? Math.round(a.rating) - Math.round(b.rating) : null);
  return { duel: d, ids, outcomes, deltas: [delta(ra, na), delta(rb, nb)] };
}

// ---------------------------------------------------------------- read

const summaryOf = (userId: string, subjectId: string): Promise<PlayerSummary> => playerSummary(userId, subjectId, DAILY_MODE);

/** The duel from the viewer's side, or null when it doesn't exist / the viewer isn't in it. */
export async function dailyInfo(duelId: string, viewerId: string): Promise<DailyDuelInfo | null> {
  const d = await db.query.duels.findFirst({ where: and(eq(duels.id, duelId), eq(duels.mode, DAILY_MODE)) });
  if (!d) return null;
  const seats = await db.select().from(dailySeats).where(eq(dailySeats.duelId, duelId)).orderBy(asc(dailySeats.seat));
  const mine = seats.find((s) => s.userId === viewerId);
  if (!mine) return null;
  const other = seats.find((s) => s !== mine)!;
  const [me, opponent] = await Promise.all([summaryOf(viewerId, d.subjectId), other.userId ? summaryOf(other.userId, d.subjectId) : null]);
  const done = !isOpen(d);
  const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(duelQuestions).where(eq(duelQuestions.duelId, duelId));
  const turn = done ? "done" : !mine.finishedAt ? "me" : !other.userId ? "waiting" : "opponent";
  let outcome: DuelOutcome | undefined;
  if (d.status === "finished") {
    const row = await db.query.duelPlayers.findFirst({ where: and(eq(schema.duelPlayers.duelId, duelId), eq(schema.duelPlayers.userId, viewerId)) });
    outcome = row?.outcome ?? undefined;
  }
  const deadline = done ? null : turn === "me" ? mine.deadline : other.userId ? other.deadline : null;
  return {
    duelId: d.id,
    subjectId: d.subjectId,
    rated: d.rated,
    status: d.status as DailyDuelInfo["status"],
    turn,
    totalQuestions: total,
    secondsPerQuestion: CFG.secondsPerQuestion,
    me,
    opponent,
    progress: { me: mine.answered, opponent: other.answered },
    myScore: mine.finishedAt || done ? mine.score : null,
    opponentScore: d.status === "finished" ? other.score : null,
    deadline: deadline?.getTime() ?? null,
    createdAt: d.startedAt.getTime(),
    outcome,
    reason: done ? (d.reason ?? undefined) : undefined,
    remindAt:
      turn === "opponent" && opponent && !opponent.isBot
        ? other.remindedAt
          ? other.remindedAt.getTime() + remindMs()
          : (mine.finishedAt?.getTime() ?? 0)
        : null,
  };
}

/** The viewer's daily duels: open ones (my turn first, then by deadline) or the 30 latest finished. */
export async function listDaily(userId: string, which: "active" | "done"): Promise<DailyDuelInfo[]> {
  const statuses = which === "active" ? (["waiting", "active"] as const) : (["finished", "aborted"] as const);
  const rows = await db
    .select({ duelId: duels.id })
    .from(dailySeats)
    .innerJoin(duels, eq(duels.id, dailySeats.duelId))
    .where(and(eq(dailySeats.userId, userId), eq(duels.mode, DAILY_MODE), inArray(duels.status, [...statuses])))
    .orderBy(desc(sql`coalesce(${duels.endedAt}, ${duels.startedAt})`))
    .limit(which === "active" ? MAX_ACTIVE_DAILY : 30);
  if (which === "active") for (const r of rows) await settleIfOverdue(r.duelId);
  const infos = (await Promise.all(rows.map((r) => dailyInfo(r.duelId, userId)))).filter((x): x is DailyDuelInfo => !!x);
  if (which === "done") return infos;
  const rank = { me: 0, opponent: 1, waiting: 2, done: 3 } as const;
  return infos.filter((i) => i.turn !== "done").sort((a, b) => rank[a.turn] - rank[b.turn] || (a.deadline ?? Infinity) - (b.deadline ?? Infinity));
}

// ---------------------------------------------------------------- periodic job

/** Settles overdue turns, finishes duels stuck with both seats done, and gives stale seeks a bot. */
export async function sweepDaily() {
  const now = new Date();
  const overdue = await db
    .selectDistinct({ duelId: dailySeats.duelId })
    .from(dailySeats)
    .innerJoin(duels, eq(duels.id, dailySeats.duelId))
    .where(and(inArray(duels.status, ["waiting", "active"]), isNotNull(dailySeats.userId), isNull(dailySeats.finishedAt), lt(dailySeats.deadline, now)));
  const stuck = await db
    .select({ duelId: dailySeats.duelId })
    .from(dailySeats)
    .innerJoin(duels, eq(duels.id, dailySeats.duelId))
    .where(and(eq(duels.status, "active"), eq(duels.mode, DAILY_MODE)))
    .groupBy(dailySeats.duelId)
    .having(sql`count(${dailySeats.finishedAt}) = 2`);
  const seeks = await db
    .select({ duelId: duels.id })
    .from(duels)
    .where(and(eq(duels.mode, DAILY_MODE), eq(duels.status, "waiting"), lt(duels.startedAt, new Date(now.getTime() - seekBotMs()))));
  for (const { duelId } of [...overdue, ...stuck]) await settle(duelId).catch((e) => console.error("daily settle", duelId, e));
  for (const { duelId } of seeks) await attachBot(duelId).catch((e) => console.error("daily bot", duelId, e));
  return { settled: overdue.length + stuck.length, botsAttached: seeks.length };
}

let sweeping = false;
export function startDailyJobs() {
  const t = setInterval(() => {
    if (sweeping) return;
    sweeping = true;
    sweepDaily()
      .catch((e) => console.error("daily sweep", e))
      .finally(() => (sweeping = false));
  }, config.DAILY_SWEEP_MS);
  t.unref();
}
