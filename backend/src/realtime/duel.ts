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
import { getRating, toPublic, type DbQuestion } from "./data.js";
import { rateDuel } from "../rating/glicko.js";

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

export const userRoom = (userId: string) => `user:${userId}`;
const expected = (a: number, b: number) => 1 / (1 + 10 ** ((b - a) / 400));

/** Active duels by user id — one live duel per user (PRD §4.12). */
export const activeDuels = new Map<string, Duel>();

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
    readonly source: "quick" | "friend" | "link" | "bot",
    a: PlayerSummary,
    b: PlayerSummary,
    private questions: DbQuestion[],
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
    });
  }

  /** Re-sync a reconnecting client (page refresh, network drop). */
  resync(userId: string) {
    const seat = this.seatOf(userId);
    if (seat === null || this.finished) return;
    this.sendMatchFound(seat);
    if (this.phase === "question") {
      this.emitTo(seat, "question.show", { index: this.index, question: toPublic(this.questions[this.index]), deadline: this.deadline, serverNow: Date.now() });
    }
  }

  private nextQuestion() {
    if (this.finished) return;
    this.index++;
    if (this.index >= this.questions.length) return void this.finish("completed");
    if (this.bothOfflineFor()) return void this.abort();
    const q = this.questions[this.index];
    this.pending = {};
    this.botPlan = null;
    this.phase = "question";
    this.shownAt = Date.now();
    this.deadline = this.shownAt + this.cfg.secondsPerQuestion * 1000;
    for (const seat of [0, 1] as Seat[]) {
      this.emitTo(seat, "question.show", { index: this.index, question: toPublic(q), deadline: this.deadline, serverNow: Date.now() });
      if (this.players[seat].isBot) this.scheduleBot(seat, q);
    }
    this.timer = setTimeout(() => this.closeQuestion(), this.deadline - Date.now() + GRACE_MS);
  }

  submit(userId: string, p: AnswerSubmitPayload) {
    const seat = this.seatOf(userId);
    if (seat === null || this.phase !== "question" || this.pending[seat]) return;
    if (p.questionId !== this.questions[this.index]?.id) return;
    if (Date.now() > this.deadline + GRACE_MS) return; // late answers are ignored
    this.pending[seat] = { ...p, at: Date.now() };
    const other = (1 - seat) as Seat;
    this.emitTo(other, "opponent.answered", { index: this.index });
    if (this.pending[0] && this.pending[1]) return this.closeQuestion();
    // A human answered and the bot is still "thinking": answer within 0.8–2.5 s so nobody waits long.
    const plan = this.botPlan;
    if (plan && plan.seat === other) {
      this.botTimers.forEach(clearTimeout);
      this.botTimers = [setTimeout(() => this.submit(this.players[other].summary.id, plan.payload), 800 + Math.random() * 1700)];
    }
  }

  private scheduleBot(seat: Seat, q: DbQuestion) {
    const bot = this.players[seat];
    const p = Math.min(0.92, Math.max(0.25, expected(bot.summary.rating, q.difficultyRating) + 0.08));
    const correct = Math.random() < p;
    const wrong = q.options.filter((o) => !q.correctAnswer.includes(o.id));
    const answer = correct ? q.correctAnswer[0] : wrong[Math.floor(Math.random() * wrong.length)].id;
    const delay = Math.min(this.cfg.secondsPerQuestion * 1000 - 800, (0.25 + Math.random() * 0.5) * q.avgTimeSec * 1000);
    const payload = { questionId: q.id, answer: [answer], confident: false };
    this.botPlan = { seat, payload };
    this.botTimers.push(setTimeout(() => this.submit(bot.summary.id, payload), delay));
  }

  private closeQuestion() {
    if (this.phase !== "question" || this.finished) return;
    if (this.timer) clearTimeout(this.timer);
    this.botTimers.forEach(clearTimeout);
    this.botTimers = [];
    this.phase = "reveal";
    const q = this.questions[this.index];
    const windowMs = this.cfg.secondsPerQuestion * 1000;

    const results = ([0, 1] as Seat[]).map((seat) => {
      const st = this.players[seat];
      const a = this.pending[seat];
      const timeMs = a ? Math.min(windowMs, a.at - this.shownAt) : windowMs;
      const isCorrect = !!a && a.answer.length > 0 && a.answer.every((x) => q.correctAnswer.includes(x)) && a.answer.length === q.correctAnswer.length;
      let confident = false;
      if (a?.confident && st.confidenceLeft > 0) {
        confident = true;
        st.confidenceLeft--;
      }
      let points: number;
      if (this.mode === "bullet") {
        // PRD §4.3: 100 + speed bonus 0–50 per correct answer.
        points = isCorrect ? 100 + Math.round(50 * Math.max(0, 1 - timeMs / windowMs)) : 0;
      } else {
        points = (isCorrect ? 1 : 0) + (confident ? (isCorrect ? 0.5 : -0.5) : 0);
      }
      st.score += points;
      if (isCorrect) st.correctTimeMs += timeMs;
      const r: PlayerQuestionResult & { questionId: string } = { questionId: q.id, answer: a?.answer ?? null, isCorrect, timeMs, confident, points };
      st.answers.push(r);
      return r;
    }) as unknown as [PlayerQuestionResult, PlayerQuestionResult];

    for (const seat of [0, 1] as Seat[]) {
      const other = (1 - seat) as Seat;
      this.emitTo(seat, "question.result", {
        index: this.index,
        correctAnswer: q.correctAnswer,
        me: results[seat],
        opponent: results[other],
        score: { me: this.players[seat].score, opponent: this.players[other].score },
      });
    }
    this.timer = setTimeout(() => this.nextQuestion(), REVEAL_MS);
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
    for (const p of this.players) if (activeDuels.get(p.summary.id) === this) activeDuels.delete(p.summary.id);
  }

  private async abort() {
    this.cleanup();
    await db.update(schema.duels).set({ status: "aborted", endedAt: new Date(), reason: "disconnect" }).where(eq(schema.duels.id, this.id));
  }

  /** PRD §4.7 winner rules + §4.8 Glicko-2, persisted in one transaction. */
  private async finish(reason: "completed" | "resign") {
    if (this.finished) return;
    this.cleanup();
    const [A, B] = this.players;

    let outcomeA: DuelOutcome;
    if (reason === "resign") outcomeA = this.resignedSeat === 0 ? "loss" : "win";
    else if (A.score !== B.score) outcomeA = A.score > B.score ? "win" : "loss";
    else if (Math.abs(A.correctTimeMs - B.correctTimeMs) < 2000) outcomeA = "draw";
    else outcomeA = A.correctTimeMs < B.correctTimeMs ? "win" : "loss";
    const outcomeB: DuelOutcome = outcomeA === "win" ? "loss" : outcomeA === "loss" ? "win" : "draw";
    const scoreA = outcomeA === "win" ? 1 : outcomeA === "draw" ? 0.5 : 0;

    const ratedForReal = this.rated && !A.isBot && !B.isBot;
    const [ra, rb] = await Promise.all([getRating(A.summary.id, this.subjectId, this.mode), getRating(B.summary.id, this.subjectId, this.mode)]);
    const [na, nb] = ratedForReal ? rateDuel(ra, rb, scoreA as 0 | 0.5 | 1) : [ra, rb];
    const xpFor = (o: DuelOutcome) => 10 + (o === "win" ? 10 : 0);
    const winnerId = outcomeA === "win" ? A.summary.id : outcomeA === "loss" ? B.summary.id : null;

    await db.transaction(async (tx) => {
      await tx.update(schema.duels).set({ status: "finished", endedAt: new Date(), winnerId, reason }).where(eq(schema.duels.id, this.id));
      for (const [st, before, after, outcome] of [
        [A, ra, na, outcomeA],
        [B, rb, nb, outcomeB],
      ] as const) {
        const seat = st === A ? 0 : 1;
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
          xp: st.isBot ? 0 : xpFor(outcome),
        });
        if (st.answers.length) {
          await tx.insert(schema.duelAnswers).values(
            st.answers.map((a) => ({ duelId: this.id, userId: st.summary.id, questionId: a.questionId, answer: a.answer, isCorrect: a.isCorrect, timeMs: a.timeMs, confident: a.confident, points: a.points })),
          );
        }
        if (st.isBot) continue;
        await tx.update(schema.users).set({ xp: sql`${schema.users.xp} + ${xpFor(outcome)}`, lastSeen: new Date() }).where(eq(schema.users.id, st.summary.id));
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
        xp: xpFor(outcome),
      };
    };
    for (const seat of [0, 1] as Seat[]) this.emitTo(seat, "duel.end", payload(seat));
  }
}
