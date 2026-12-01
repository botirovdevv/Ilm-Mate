import { MODE_CONFIG, type PlayerSummary, type Question } from "@/lib/types/domain";
import type {
  AnswerSubmitPayload,
  ClientToServerEvents,
  DuelEndPayload,
  PlayerQuestionResult,
  QueueJoinPayload,
  ServerToClientEvents,
} from "@/lib/types/events";
import { QUESTIONS_BY_SUBJECT, MATH_QUESTIONS } from "@/mocks/questions";
import { Emitter, type DuelTransport } from "./transport";
import { saveDuelRecord, type DuelRecord } from "./duel-records";

const BOT_NAMES = [
  { name: "Sardor", username: "sardor_07", region: "Samarqand" },
  { name: "Madina", username: "madina.m", region: "Farg‘ona" },
  { name: "Jasur", username: "jasur_dtm", region: "Buxoro" },
  { name: "Nilufar", username: "nilu_math", region: "Toshkent" },
];
const COLORS = ["#ff9f1c", "#9b6bf2", "#ff5a5f", "#1fa4f2", "#3ec41f"];

const rand = (min: number, max: number) => min + Math.random() * (max - min);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const expected = (a: number, b: number) => 1 / (1 + 10 ** ((b - a) / 400));

/**
 * Simulates the duel server (PRD §4, §9.3) with a bot opponent.
 * Uses exactly the same events as the real socket, so the UI cannot tell the difference.
 */
export class MockDuelTransport implements DuelTransport {
  private bus = new Emitter();
  private cancelled = false;
  private pendingAnswer: ((p: AnswerSubmitPayload) => void) | null = null;
  private resigned = false;

  constructor(private me: PlayerSummary) {}

  on<K extends keyof ServerToClientEvents>(event: K, handler: ServerToClientEvents[K]) {
    return this.bus.on(event, handler as never);
  }

  emit<K extends keyof ClientToServerEvents>(
    event: K,
    ...args: Parameters<ClientToServerEvents[K]>
  ) {
    const payload = args[0];
    switch (event) {
      case "queue.join":
        void this.run(payload as QueueJoinPayload);
        break;
      case "queue.leave":
        this.cancelled = true;
        break;
      case "answer.submit":
        this.pendingAnswer?.(payload as AnswerSubmitPayload);
        break;
      case "duel.resign":
        this.resigned = true;
        this.pendingAnswer?.({ questionId: "", answer: [], confident: false });
        break;
      case "reaction.send":
        // The bot answers a greeting now and then.
        if (Math.random() < 0.6)
          setTimeout(
            () => this.bus.fire("reaction.send", { from: "opponent", code: "gl" }),
            rand(600, 1600),
          );
        break;
    }
  }

  disconnect() {
    this.cancelled = true;
    this.bus.clear();
  }

  private async run(join: QueueJoinPayload) {
    const cfg = MODE_CONFIG[join.mode];
    await sleep(rand(1800, 3200));
    if (this.cancelled) return;

    const who = BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)];
    const opponent: PlayerSummary = {
      id: `bot-${who.username}`,
      username: who.username,
      name: who.name,
      region: who.region,
      avatarColor: COLORS[Math.floor(Math.random() * COLORS.length)],
      rating: Math.round(this.me.rating + rand(-60, 70)),
      rd: 80,
      isBot: true,
    };
    const duelId = Math.random().toString(36).slice(2, 10);
    const pool = [...(QUESTIONS_BY_SUBJECT[join.subjectId] ?? MATH_QUESTIONS)]
      .sort(() => Math.random() - 0.5)
      .slice(0, cfg.questions)
      .sort((a, b) => a.difficultyRating - b.difficultyRating); // easy → hard (PRD §4.5)

    this.bus.fire("match.found", {
      duelId,
      mode: join.mode,
      subjectId: join.subjectId,
      rated: join.rated,
      totalQuestions: pool.length,
      me: this.me,
      opponent,
    });

    await sleep(1600);
    for (let s = 3; s > 0; s--) {
      if (this.cancelled) return;
      this.bus.fire("duel.countdown", { seconds: s });
      await sleep(900);
    }

    const score = { me: 0, opponent: 0 };
    const time = { me: 0, opponent: 0 };
    const results: DuelRecord["questions"] = [];
    let confidenceLeft = 2;

    for (let i = 0; i < pool.length; i++) {
      if (this.cancelled || this.resigned) break;
      const question = pool[i];
      const windowMs = cfg.secondsPerQuestion * 1000;
      const shownAt = Date.now();
      const { correctAnswer: _c, explanation: _e, distractorNotes: _d, ...publicQ } = question;
      void _c; void _e; void _d;

      this.bus.fire("question.show", {
        index: i,
        question: publicQ,
        deadline: shownAt + windowMs,
        serverNow: shownAt,
      });

      const bot = this.botAnswer(question, opponent.rating, windowMs);
      const botTimer = setTimeout(
        () => !this.cancelled && this.bus.fire("opponent.answered", { index: i }),
        bot.timeMs,
      );

      const mine = await new Promise<AnswerSubmitPayload | null>((resolve) => {
        const timeout = setTimeout(() => resolve(null), windowMs);
        this.pendingAnswer = (p) => {
          clearTimeout(timeout);
          resolve(p);
        };
      });
      this.pendingAnswer = null;
      if (this.cancelled) {
        clearTimeout(botTimer);
        return;
      }
      if (this.resigned) {
        clearTimeout(botTimer);
        break;
      }

      const myTime = mine ? Date.now() - shownAt : windowMs;
      // Wait for the bot if it has not answered yet (Blitz is synchronous, PRD §4.6).
      const remainingBot = bot.timeMs - myTime;
      if (remainingBot > 0) await sleep(Math.min(remainingBot, 2500));
      clearTimeout(botTimer);
      const botTime = Math.min(bot.timeMs, myTime + 2500);

      const myCorrect = !!mine && mine.answer[0] === question.correctAnswer[0];
      let confident = false;
      if (mine?.confident && confidenceLeft > 0) {
        confident = true;
        confidenceLeft--;
      }
      const myPoints = (myCorrect ? 1 : 0) + (confident ? (myCorrect ? 0.5 : -0.5) : 0);
      const botPoints = bot.correct ? 1 : 0;
      score.me += myPoints;
      score.opponent += botPoints;
      time.me += myCorrect ? myTime : 0;
      time.opponent += bot.correct ? botTime : 0;

      const meResult: PlayerQuestionResult = {
        answer: mine?.answer ?? null,
        isCorrect: myCorrect,
        timeMs: myTime,
        confident,
        points: myPoints,
      };
      const oppResult: PlayerQuestionResult = {
        answer: [bot.answer],
        isCorrect: bot.correct,
        timeMs: botTime,
        confident: false,
        points: botPoints,
      };
      results.push({ question, me: meResult, opponent: oppResult });

      this.bus.fire("question.result", {
        index: i,
        correctAnswer: question.correctAnswer,
        me: meResult,
        opponent: oppResult,
        score: { ...score },
      });
      await sleep(1800);
    }

    if (this.cancelled) return;

    // Winner: points, then total time on correct answers; <2s difference = draw (PRD §4.7).
    let outcome: DuelEndPayload["outcome"];
    if (this.resigned) outcome = "loss";
    else if (score.me !== score.opponent) outcome = score.me > score.opponent ? "win" : "loss";
    else if (Math.abs(time.me - time.opponent) < 2000) outcome = "draw";
    else outcome = time.me < time.opponent ? "win" : "loss";

    // Elo-style approximation of the Glicko-2 update for the mock (real one is server-side).
    const s = outcome === "win" ? 1 : outcome === "draw" ? 0.5 : 0;
    const k = this.me.rd > 110 ? 40 : 24;
    const delta = join.rated ? Math.round(k * (s - expected(this.me.rating, opponent.rating))) : 0;

    const end: DuelEndPayload = {
      duelId,
      outcome,
      reason: this.resigned ? "resign" : "completed",
      score,
      totalTimeMs: time,
      rating: { before: this.me.rating, after: this.me.rating + delta, delta },
      xp: 10 + (outcome === "win" ? 10 : 0),
    };
    saveDuelRecord({
      duelId,
      mode: join.mode,
      subjectId: join.subjectId,
      rated: join.rated,
      me: this.me,
      opponent,
      questions: results,
      end,
      finishedAt: Date.now(),
    });
    this.bus.fire("duel.end", end);
  }

  /** Bot accuracy and speed modelled from rating vs question difficulty (PRD §4.1.6). */
  private botAnswer(question: Question, rating: number, windowMs: number) {
    const pCorrect = Math.min(0.92, Math.max(0.25, expected(rating, question.difficultyRating) + 0.08));
    const correct = Math.random() < pCorrect;
    const wrong = question.options.filter((o) => o.id !== question.correctAnswer[0]);
    const answer = correct
      ? question.correctAnswer[0]
      : wrong[Math.floor(Math.random() * wrong.length)].id;
    const timeMs = Math.min(windowMs - 500, rand(0.25, 0.75) * question.avgTimeSec * 1000);
    return { correct, answer, timeMs };
  }
}
