// Server-authoritative duel (PRD §4.6–4.12, events §9.3).
// The server owns the clock, question order and scoring; clients only render.
import { randomUUID } from "node:crypto";
import type { Server } from "socket.io";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "../db/index.js";
import { MODE_CONFIG, type DuelMode, type PlayerSummary } from "../contract/domain.js";
import type {
  AnswerSubmitPayload,
  ClientToServerEvents,
  DuelEndPayload,
  DuelOutcome,
  PlayerQuestionResult,
  ReactionCode,
  ServerToClientEvents,
} from "../contract/events.js";
import { getRating, pickQuestions, playerSummary, toPublic, type DbQuestion } from "./data.js";
import { rateDuel } from "../rating/glicko.js";
import { assessPlayer } from "./anticheat.js";
import { isOnline, userRoom } from "./hub.js";
import { notifyDuelResult } from "../social/notifications.js";
import { awardXp } from "../leagues/leagues.js";

type IO = Server<ClientToServerEvents, ServerToClientEvents>;
type Seat = 0 | 1;

interface PlayerState {
  summary: PlayerSummary;
  isBot: boolean;
  score: number;
  correctTimeMs: number;
  confidenceLeft: number;
  tabSwitches: number;
  answers: (PlayerQuestionResult & { questionId: string })[];
}

const COUNTDOWN_S = 3;
const REVEAL_MS = 1800;
const GRACE_MS = 400; // network allowance after the deadline
const DISCONNECT_ABORT_MS = 30_000;

export { userRoom };

/** PRD §4.7 winner rules from A's side: more points wins; a tie goes to less time on correct answers; < 2 s apart is a draw. */
export function decideOutcome(a: { score: number; correctTimeMs: number }, b: { score: number; correctTimeMs: number }): DuelOutcome {
  if (a.score !== b.score) return a.score > b.score ? "win" : "loss";
  if (Math.abs(a.correctTimeMs - b.correctTimeMs) < 2000) return "draw";
  return a.correctTimeMs < b.correctTimeMs ? "win" : "loss";
}
export const flipOutcome = (o: DuelOutcome): DuelOutcome => (o === "win" ? "loss" : o === "loss" ? "win" : "draw");
/** XP per duel (PRD §7): 10 for playing, +10 for a win. */
export const xpFor = (o: DuelOutcome) => 10 + (o === "win" ? 10 : 0);

/** Points for one closed question (PRD §4.6): Bullet 100 + speed bonus; others 1 per correct ± 0.5 for "Ishonchim komil". */
export function scoreAnswer(mode: DuelMode, isCorrect: boolean, timeMs: number, windowMs: number, confident: boolean) {
  return mode === "bullet"
    ? isCorrect ? 100 + Math.round(50 * Math.max(0, 1 - timeMs / windowMs)) : 0
    : (isCorrect ? 1 : 0) + (confident ? (isCorrect ? 0.5 : -0.5) : 0);
}
const expected = (a: number, b: number) => 1 / (1 + 10 ** ((b - a) / 400));

/** Active duels by user id — one live duel per user (PRD §4.12). */
export const activeDuels = new Map<string, Duel>();

export type DuelSource = "quick" | "friend" | "link" | "bot" | "tournament" | "class";

/** Final result handed to `onEnd` (tournaments): seat 0 = `a`, seat 1 = `b`. Aborted duels have no winner. */
export interface DuelEndInfo {
  duelId: string;
  aborted: boolean;
  winnerId: string | null;
  scores: [number, number];
}
/** Tournament game context: shown in `match.found`; `onEnd` runs after the result is stored. */
export interface DuelTournamentHook {
  id: string;
  name: string;
  round: number;
  onEnd: (r: DuelEndInfo) => void;
}

/** Recently finished duels, kept for REMATCH_WINDOW_MS so players can ask for a rematch. */
export interface FinishedDuel {
  id: string;
  mode: DuelMode;
  subjectId: string;
  rated: boolean;
  source: DuelSource;
  players: [PlayerSummary, PlayerSummary];
  expiresAt: number;
  /** Users who asked for a rematch and are waiting for the other side. */
  requested: Set<string>;
  starting: boolean;
  rematchDuelId: string | null;
}
export const REMATCH_WINDOW_MS = 120_000;
export const finishedDuels = new Map<string, FinishedDuel>();

/** Users whose next duel is being created (DB inserts in flight) — guards against double starts. */
export const startingUsers = new Set<string>();

/** True when the user has a live duel or one is being created for them. */
export const isBusy = (userId: string) => activeDuels.has(userId) || startingUsers.has(userId);

export class Duel {
  readonly id = randomUUID();
  readonly cfg: { questions: number; secondsPerQuestion: number };
  private players: [PlayerState, PlayerState];
  private index = -1;
  private deadline = 0;
  private shownAt = 0;
  private timer: NodeJS.Timeout | null = null;
  private botTimers: NodeJS.Timeout[] = [];
  private pending: Partial<Record<Seat, AnswerSubmitPayload & { at: number }>> = {};
  private botPlan: { seat: Seat; payload: AnswerSubmitPayload } | null = null;
  private finished = false;
  private resignedSeat: Seat | null = null;
  private phase: "countdown" | "question" | "reveal" | "ended" = "countdown";

  constructor(
    private io: IO,
    readonly mode: DuelMode,
    readonly subjectId: string,
    readonly rated: boolean,
    readonly source: DuelSource,
    a: PlayerSummary,
    b: PlayerSummary,
    private questions: DbQuestion[],
    readonly tournament: DuelTournamentHook | null = null,
  ) {
    this.cfg = MODE_CONFIG[mode === "daily" ? "rapid" : mode];
    const mk = (s: PlayerSummary): PlayerState => ({
      summary: s,
      isBot: !!s.isBot,
      score: 0,
      correctTimeMs: 0,
      confidenceLeft: mode === "bullet" ? 0 : 2,
      tabSwitches: 0,
      answers: [],
    });
    this.players = [mk(a), mk(b)];
  }

  /** Loads both players, picks questions and starts a duel. Bots never make a duel rated (PRD §4.1.6). */
  /** Extra end hook (teacher-run class duels): called like `tournament.onEnd`, after the result is stored. */
  onEndHook: ((r: DuelEndInfo) => void) | null = null;

  /** Live progress for a watcher (the class teacher): per seat score, current question index, done flag. */
  snapshot() {
    return {
      duelId: this.id,
      total: this.questions.length,
      finished: this.finished,
      seats: ([0, 1] as Seat[]).map((s) => ({ userId: this.players[s].summary.id, score: this.players[s].score, index: Math.max(0, this.seats[s].idx), done: this.seats[s].done })),
    };
  }

  static async launch(io: IO, o: { mode: DuelMode; subjectId: string; rated: boolean; source: DuelSource; a: string; b: string; tournament?: DuelTournamentHook; onEnd?: (r: DuelEndInfo) => void }) {
    const mode = (o.mode === "daily" ? "rapid" : o.mode) as DuelMode;
    const ids = [o.a, o.b];
    ids.forEach((id) => startingUsers.add(id));
    try {
      const [pa, pb] = await Promise.all([playerSummary(o.a, o.subjectId, mode), playerSummary(o.b, o.subjectId, mode)]);
      const humans = [pa, pb].filter((p) => !p.isBot).map((p) => p.id);
      const qs = await pickQuestions(o.subjectId, (pa.rating + pb.rating) / 2, MODE_CONFIG[mode].questions, humans);
      const duel = new Duel(io, mode, o.subjectId, o.rated && !pa.isBot && !pb.isBot, o.source, pa, pb, qs, o.tournament ?? null);
      duel.onEndHook = o.onEnd ?? null;
      await duel.start();
      return duel;
    } finally {
      ids.forEach((id) => startingUsers.delete(id));
    }
  }

  seatOf(userId: string): Seat | null {
    return this.players[0].summary.id === userId ? 0 : this.players[1].summary.id === userId ? 1 : null;
  }

  private emitTo<K extends keyof ServerToClientEvents>(seat: Seat, event: K, ...args: Parameters<ServerToClientEvents[K]>) {
    const p = this.players[seat];
    if (!p.isBot) this.io.to(userRoom(p.summary.id)).emit(event, ...args);
  }

  async start() {
    await db.insert(schema.duels).values({ id: this.id, mode: this.mode, subjectId: this.subjectId, rated: this.rated, source: this.source });
    await db.insert(schema.duelQuestions).values(this.questions.map((q, order) => ({ duelId: this.id, questionId: q.id, order })));
    for (const seat of [0, 1] as Seat[]) {
      if (!this.players[seat].isBot) activeDuels.set(this.players[seat].summary.id, this);
      this.sendMatchFound(seat);
    }
    let s = COUNTDOWN_S;
    const tick = () => {
      if (this.finished) return;
      if (s === 0) return this.nextQuestion();
      for (const seat of [0, 1] as Seat[]) this.emitTo(seat, "duel.countdown", { seconds: s });
      s--;
      this.timer = setTimeout(tick, 900);
    };
    this.timer = setTimeout(tick, 1600);
  }

  private sendMatchFound(seat: Seat) {
    const other = (1 - seat) as Seat;
    this.emitTo(seat, "match.found", {
      duelId: this.id,
      mode: this.mode,
      subjectId: this.subjectId,
      rated: this.rated,
      totalQuestions: this.questions.length,
      me: this.players[seat].summary,
      opponent: this.players[other].summary,
      ...(this.tournament ? { tournament: { id: this.tournament.id, name: this.tournament.name, round: this.tournament.round } } : {}),
    });
  }

  /** Re-sync a reconnecting client (page refresh, network drop). */
  resync(userId: string) {
    const seat = this.seatOf(userId);
    if (seat === null || this.finished) return;
    this.sendMatchFound(seat);
    const st = this.seats[seat];
    if (st.open) {
      this.emitTo(seat, "question.show", { index: st.idx, question: toPublic(this.questions[st.idx]), deadline: st.deadline, serverNow: Date.now() });
    }
  }

  // Each seat moves through the questions at its own pace (no waiting for the opponent).
  private seats: { idx: number; deadline: number; shownAt: number; timer: NodeJS.Timeout | null; open: boolean; done: boolean }[] = [
    { idx: -1, deadline: 0, shownAt: 0, timer: null, open: false, done: false },
    { idx: -1, deadline: 0, shownAt: 0, timer: null, open: false, done: false },
  ];

  private nextQuestion() {
    this.phase = "question";
    this.advance(0);
    this.advance(1);
  }

  private advance(seat: Seat) {
    if (this.finished) return;
    const st = this.seats[seat];
    st.idx++;
    if (st.idx >= this.questions.length) {
      st.done = true;
      st.open = false;
      if (this.seats[0].done && this.seats[1].done) void this.finish("completed");
      return;
    }
    const q = this.questions[st.idx];
    st.open = true;
    st.shownAt = Date.now();
    st.deadline = st.shownAt + this.cfg.secondsPerQuestion * 1000;
    this.index = Math.max(this.seats[0].idx, this.seats[1].idx);
    this.shownAt = st.shownAt;
    this.deadline = st.deadline;
    this.emitTo(seat, "question.show", { index: st.idx, question: toPublic(q), deadline: st.deadline, serverNow: Date.now() });
    if (this.players[seat].isBot) this.scheduleBot(seat, q);
    st.timer = setTimeout(() => this.closeSeat(seat, null), st.deadline - Date.now() + GRACE_MS);
  }

  submit(userId: string, p: AnswerSubmitPayload) {
    const seat = this.seatOf(userId);
    if (seat === null || this.finished) return;
    const st = this.seats[seat];
    if (!st.open || p.questionId !== this.questions[st.idx]?.id) return;
    if (Date.now() > st.deadline + GRACE_MS) return;
    this.closeSeat(seat, { ...p, at: Date.now() });
  }

  private scheduleBot(seat: Seat, q: DbQuestion) {
    const bot = this.players[seat];
    const p = Math.min(0.92, Math.max(0.25, expected(bot.summary.rating, q.difficultyRating) + 0.08));
    const correct = Math.random() < p;
    const wrong = q.options.filter((o) => !q.correctAnswer.includes(o.id));
    const answer = correct ? q.correctAnswer[0] : wrong[Math.floor(Math.random() * wrong.length)].id;
    const delay = Math.min(this.cfg.secondsPerQuestion * 1000 - 800, (0.15 + Math.random() * 0.35) * q.avgTimeSec * 1000);
    this.botTimers.push(setTimeout(() => this.submit(bot.summary.id, { questionId: q.id, answer: [answer], confident: false }), delay));
  }

  private closeSeat(seat: Seat, a: (AnswerSubmitPayload & { at: number }) | null) {
    const st = this.seats[seat];
    if (!st.open || this.finished) return;
    st.open = false;
    if (st.timer) clearTimeout(st.timer);
    const q = this.questions[st.idx];
    const ps = this.players[seat];
    const windowMs = this.cfg.secondsPerQuestion * 1000;
    const timeMs = a ? Math.min(windowMs, a.at - st.shownAt) : windowMs;
    const isCorrect = !!a && a.answer.length === q.correctAnswer.length && a.answer.every((x) => q.correctAnswer.includes(x));
    let confident = false;
    if (a?.confident && ps.confidenceLeft > 0) {
      confident = true;
      ps.confidenceLeft--;
    }
    const points = scoreAnswer(this.mode, isCorrect, timeMs, windowMs, confident);
    ps.score += points;
    if (isCorrect) ps.correctTimeMs += timeMs;
    const r = { questionId: q.id, answer: a?.answer ?? null, isCorrect, timeMs, confident, points };
    ps.answers.push(r);

    const other = (1 - seat) as Seat;
    // Seats move at their own pace: the opponent may not have reached this question yet.
    // Then their result is null here and reaches this seat later through `opponent.answered`.
    const found = this.players[other].answers.find((x) => x.questionId === q.id);
    const oppRes = found ? { answer: found.answer, isCorrect: found.isCorrect, timeMs: found.timeMs, confident: found.confident, points: found.points } : null;
    const { questionId: _q, ...mine } = r;
    void _q;
    this.emitTo(seat, "question.result", {
      index: st.idx,
      correctAnswer: q.correctAnswer,
      me: mine,
      opponent: oppRes,
      score: { me: ps.score, opponent: this.players[other].score },
    });
    // Tell the other seat how this seat did (right/wrong and score, never the picked option).
    this.emitTo(other, "opponent.answered", { index: st.idx, isCorrect, score: ps.score });
    st.timer = setTimeout(() => this.advance(seat), 1100);
  }

  react(userId: string, code: ReactionCode) {
    const seat = this.seatOf(userId);
    if (seat === null) return;
    this.emitTo((1 - seat) as Seat, "reaction.send", { from: "opponent", code });
  }

  focusLost(userId: string) {
    const seat = this.seatOf(userId);
    if (seat !== null) this.players[seat].tabSwitches++;
  }

  resign(userId: string) {
    const seat = this.seatOf(userId);
    if (seat === null || this.finished) return;
    this.resignedSeat = seat;
    void this.finish("resign");
  }

  /** True when no human seat has a connected socket. */
  private bothOfflineFor() {
    const humans = this.players.filter((p) => !p.isBot);
    return humans.every((p) => (this.io.sockets.adapter.rooms.get(userRoom(p.summary.id))?.size ?? 0) === 0) && Date.now() - this.shownAt > DISCONNECT_ABORT_MS;
  }

  private cleanup() {
    this.finished = true;
    this.phase = "ended";
    if (this.timer) clearTimeout(this.timer);
    this.botTimers.forEach(clearTimeout);
    for (const st of this.seats) if (st.timer) clearTimeout(st.timer);
    for (const p of this.players) if (activeDuels.get(p.summary.id) === this) activeDuels.delete(p.summary.id);
  }

  private async abort() {
    this.cleanup();
    await db.update(schema.duels).set({ status: "aborted", endedAt: new Date(), reason: "disconnect" }).where(eq(schema.duels.id, this.id));
    const info = { duelId: this.id, aborted: true, winnerId: null, scores: [this.players[0].score, this.players[1].score] as [number, number] };
    this.tournament?.onEnd(info);
    this.onEndHook?.(info);
  }

  /** PRD §4.7 winner rules + §4.8 Glicko-2, persisted in one transaction. */
  private async finish(reason: "completed" | "resign") {
    if (this.finished) return;
    this.cleanup();
    const [A, B] = this.players;

    const outcomeA: DuelOutcome =
      reason === "resign" ? (this.resignedSeat === 0 ? "loss" : "win") : decideOutcome(A, B);
    const outcomeB = flipOutcome(outcomeA);
    const scoreA = outcomeA === "win" ? 1 : outcomeA === "draw" ? 0.5 : 0;

    const ratedForReal = this.rated && !A.isBot && !B.isBot;
    const [ra, rb] = await Promise.all([getRating(A.summary.id, this.subjectId, this.mode), getRating(B.summary.id, this.subjectId, this.mode)]);
    const [na, nb] = ratedForReal ? rateDuel(ra, rb, scoreA as 0 | 0.5 | 1) : [ra, rb];
    const winnerId = outcomeA === "win" ? A.summary.id : outcomeA === "loss" ? B.summary.id : null;
    const integrity = [A, B].map((p) =>
      assessPlayer({
        rating: p.summary.rating,
        tabSwitches: p.tabSwitches,
        isBot: p.isBot,
        questions: this.questions,
        answers: p.answers.map((a) => ({ questionId: a.questionId, isCorrect: a.isCorrect, timeMs: a.timeMs, answered: a.answer !== null })),
      }),
    );

    const xpGranted = [0, 0];
    await db.transaction(async (tx) => {
      await tx.update(schema.duels).set({ status: "finished", endedAt: new Date(), winnerId, reason }).where(eq(schema.duels.id, this.id));
      for (const [st, before, after, outcome] of [
        [A, ra, na, outcomeA],
        [B, rb, nb, outcomeB],
      ] as const) {
        const seat = st === A ? 0 : 1;
        // XP through the league ledger (daily cap + weekly league row); bots get none.
        xpGranted[seat] = st.isBot ? 0 : await awardXp(tx, st.summary.id, xpFor(outcome));
        await tx.insert(schema.duelPlayers).values({
          duelId: this.id,
          userId: st.summary.id,
          seat,
          score: st.score,
          totalTimeMs: st.correctTimeMs,
          ratingBefore: before.rating,
          ratingAfter: after.rating,
          outcome,
          tabSwitches: st.tabSwitches,
          suspicious: integrity[seat].suspicious,
          suspicionReasons: integrity[seat].reasons,
          xp: xpGranted[seat],
        });
        if (st.answers.length) {
          await tx.insert(schema.duelAnswers).values(
            st.answers.map((a) => ({ duelId: this.id, userId: st.summary.id, questionId: a.questionId, answer: a.answer, isCorrect: a.isCorrect, timeMs: a.timeMs, confident: a.confident, points: a.points })),
          );
        }
        if (st.isBot) continue;
        await tx.update(schema.users).set({ lastSeen: new Date() }).where(eq(schema.users.id, st.summary.id));
        if (ratedForReal) {
          await tx
            .update(schema.ratings)
            .set({
              rating: after.rating,
              rd: after.rd,
              vol: after.vol,
              games: sql`${schema.ratings.games} + 1`,
              wins: sql`${schema.ratings.wins} + ${outcome === "win" ? 1 : 0}`,
              losses: sql`${schema.ratings.losses} + ${outcome === "loss" ? 1 : 0}`,
              draws: sql`${schema.ratings.draws} + ${outcome === "draw" ? 1 : 0}`,
              peak: sql`greatest(${schema.ratings.peak}, ${after.rating})`,
              updatedAt: new Date(),
            })
            .where(and(eq(schema.ratings.userId, st.summary.id), eq(schema.ratings.subjectId, this.subjectId), eq(schema.ratings.mode, this.mode)));
          await tx.insert(schema.ratingHistory).values({ userId: st.summary.id, subjectId: this.subjectId, mode: this.mode, rating: after.rating, duelId: this.id });
        }
      }
      // Calibrate question difficulty from this duel's answers (PRD §3.5, simple counters).
      for (const st of [A, B]) {
        for (const a of st.answers) {
          await tx
            .update(schema.questions)
            .set({ timesAnswered: sql`${schema.questions.timesAnswered} + 1`, timesCorrect: sql`${schema.questions.timesCorrect} + ${a.isCorrect ? 1 : 0}` })
            .where(eq(schema.questions.id, a.questionId));
        }
      }
    });

    const payload = (seat: Seat): DuelEndPayload => {
      const me = this.players[seat];
      const other = this.players[(1 - seat) as Seat];
      const before = seat === 0 ? ra : rb;
      const after = seat === 0 ? na : nb;
      const outcome = seat === 0 ? outcomeA : outcomeB;
      return {
        duelId: this.id,
        outcome,
        reason,
        score: { me: me.score, opponent: other.score },
        totalTimeMs: { me: me.correctTimeMs, opponent: other.correctTimeMs },
        rating: { before: Math.round(before.rating), after: Math.round(after.rating), delta: Math.round(after.rating) - Math.round(before.rating) },
        xp: xpGranted[seat],
        integrity: { me: integrity[seat], opponent: integrity[1 - seat] },
      };
    };
    this.tournament?.onEnd({ duelId: this.id, aborted: false, winnerId, scores: [A.score, B.score] });
    this.onEndHook?.({ duelId: this.id, aborted: false, winnerId, scores: [A.score, B.score] });
    // Tournament games have no rematch (the tournament pairs the next game).
    if (!this.tournament) finishedDuels.set(this.id, {
      id: this.id,
      mode: this.mode,
      subjectId: this.subjectId,
      rated: this.rated,
      source: this.source,
      players: [A.summary, B.summary],
      expiresAt: Date.now() + REMATCH_WINDOW_MS,
      requested: new Set(),
      starting: false,
      rematchDuelId: null,
    });
    setTimeout(() => finishedDuels.delete(this.id), REMATCH_WINDOW_MS + 5000).unref();
    // Check presence before duel.end so "saw the result live" is judged at finish time.
    const online = this.players.map((p) => isOnline(p.summary.id));
    for (const seat of [0, 1] as Seat[]) this.emitTo(seat, "duel.end", payload(seat));
    for (const seat of [0, 1] as Seat[]) {
      const me = this.players[seat];
      if (me.isBot) continue;
      const p = payload(seat);
      void notifyDuelResult({
        userId: me.summary.id,
        opponent: this.players[(1 - seat) as Seat].summary,
        duelId: this.id,
        subjectId: this.subjectId,
        mode: this.mode,
        outcome: p.outcome,
        delta: ratedForReal ? p.rating.delta : null,
        seenLive: online[seat],
      }).catch((e) => console.error("duel_result notification", e));
    }
  }
}
