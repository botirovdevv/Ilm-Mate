// Anti-cheat signals (PRD §4.11). Statistical checks run once at duel end, per player.
// They only flag a result as "suspicious" for review — they never change the outcome or rating.
import type { IntegrityFlag, IntegrityReason } from "../contract/events.js";
import type { DbQuestion } from "./data.js";

export interface AnswerSample {
  questionId: string;
  isCorrect: boolean;
  timeMs: number;
  answered: boolean;
}

/** Thresholds, exported so they can be tuned / tested in one place. */
export const ANTICHEAT = {
  /** Reading speed used for the "too fast to have read it" floor (chars per second). */
  readCharsPerSec: 40,
  /** Absolute floor for any correct answer, regardless of length. */
  minAnswerMs: 1200,
  /** Fraction of a question's average solve time below which a correct answer counts as fast. */
  fastVsAvgRatio: 0.15,
  /** Flag when at least this many correct answers are implausibly fast… */
  fastCorrectMin: 3,
  /** …and they make up at least this share of the player's correct answers. */
  fastCorrectShare: 0.5,
  /** Accuracy vs rating: flag when the z-score of correct answers vs Elo expectation exceeds this… */
  zScore: 2.5,
  /** …and correct answers were also quick (median time / question avg time below this). */
  overperformSpeedRatio: 0.4,
  /** Minimum answered questions before the accuracy check runs. */
  minSample: 5,
  /** Tab switches during one duel that are flagged on their own. */
  tabSwitchesMax: 3,
  /** Fewer tab switches still flag when combined with near-perfect accuracy. */
  tabSwitchesWithAccuracy: 2,
  highAccuracy: 0.85,
} as const;

const expected = (rating: number, difficulty: number) => 1 / (1 + 10 ** ((difficulty - rating) / 400));
const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Minimum plausible time to read the stem + options and click the right one. */
export function minPlausibleMs(q: DbQuestion): number {
  const chars = q.stem.length + q.options.reduce((s, o) => s + o.text.length, 0);
  const readMs = (chars / ANTICHEAT.readCharsPerSec) * 1000;
  const avgMs = q.avgTimeSec * 1000 * ANTICHEAT.fastVsAvgRatio;
  return Math.max(ANTICHEAT.minAnswerMs, Math.min(readMs, avgMs || readMs));
}

export function assessPlayer(input: { rating: number; tabSwitches: number; answers: AnswerSample[]; questions: DbQuestion[]; isBot: boolean }): IntegrityFlag {
  if (input.isBot) return { suspicious: false, reasons: [] };
  const byId = new Map(input.questions.map((q) => [q.id, q]));
  const reasons: IntegrityReason[] = [];
  const rows = input.answers.map((a) => ({ a, q: byId.get(a.questionId) })).filter((r): r is { a: AnswerSample; q: DbQuestion } => !!r.q);
  const correct = rows.filter((r) => r.a.isCorrect);

  // 1) Implausibly fast correct answers relative to question length / average solve time.
  const fast = correct.filter((r) => r.a.timeMs < minPlausibleMs(r.q));
  if (fast.length >= ANTICHEAT.fastCorrectMin && fast.length / correct.length >= ANTICHEAT.fastCorrectShare) reasons.push("fast_correct");

  // 2) Accuracy far above what the player's rating predicts on these questions, while also fast.
  const answered = rows.filter((r) => r.a.answered);
  if (answered.length >= ANTICHEAT.minSample) {
    const ps = answered.map((r) => expected(input.rating, r.q.difficultyRating));
    const mean = ps.reduce((s, p) => s + p, 0);
    const variance = ps.reduce((s, p) => s + p * (1 - p), 0);
    const z = variance > 0 ? (answered.filter((r) => r.a.isCorrect).length - mean) / Math.sqrt(variance) : 0;
    const speed = median(correct.map((r) => r.a.timeMs / Math.max(1, r.q.avgTimeSec * 1000)));
    if (z >= ANTICHEAT.zScore && correct.length && speed < ANTICHEAT.overperformSpeedRatio) reasons.push("accuracy_vs_rating");
  }

  // 3) Leaving the tab (looking answers up) — alone if excessive, or combined with near-perfect accuracy.
  const accuracy = rows.length ? correct.length / rows.length : 0;
  if (input.tabSwitches >= ANTICHEAT.tabSwitchesMax || (input.tabSwitches >= ANTICHEAT.tabSwitchesWithAccuracy && accuracy >= ANTICHEAT.highAccuracy)) {
    reasons.push("tab_switches");
  }

  return { suspicious: reasons.length > 0, reasons };
}
