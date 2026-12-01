// Shared with frontend/src/lib/types/events.ts — keep both copies identical.
// Real-time contract — PRD §9.3. Channel `duel:<id>`.
// This file is the single source of truth agreed with the backend.

import type { DuelMode, PlayerSummary, PublicQuestion } from "./domain.js";

export interface QueueJoinPayload {
  subjectId: string;
  mode: DuelMode;
  rated: boolean;
  language: string;
  /** Skip matchmaking and play the bot immediately (always unrated, PRD §4.1.6). */
  vsBot?: boolean;
}

export interface MatchFoundPayload {
  duelId: string;
  mode: DuelMode;
  subjectId: string;
  rated: boolean;
  totalQuestions: number;
  me: PlayerSummary;
  opponent: PlayerSummary;
}

export interface CountdownPayload {
  seconds: number;
}

export interface QuestionShowPayload {
  index: number; // 0-based
  question: PublicQuestion;
  /** Server epoch ms when the question closes — the only clock we trust. */
  deadline: number;
  serverNow: number;
}

export interface AnswerSubmitPayload {
  questionId: string;
  answer: string[];
  confident: boolean;
}

export interface OpponentAnsweredPayload {
  index: number;
}

export interface PlayerQuestionResult {
  answer: string[] | null;
  isCorrect: boolean;
  timeMs: number;
  confident: boolean;
  points: number;
}

export interface QuestionResultPayload {
  index: number;
  correctAnswer: string[];
  me: PlayerQuestionResult;
  opponent: PlayerQuestionResult;
  score: { me: number; opponent: number };
}

export type ReactionCode = "hi" | "wow" | "fire" | "gl" | "thanks" | "gg";

export interface ReactionPayload {
  from: "me" | "opponent";
  code: ReactionCode;
}

export type DuelOutcome = "win" | "loss" | "draw";

export interface DuelEndPayload {
  duelId: string;
  outcome: DuelOutcome;
  reason: "completed" | "resign" | "disconnect";
  score: { me: number; opponent: number };
  totalTimeMs: { me: number; opponent: number };
  rating: { before: number; after: number; delta: number };
  xp: number;
  /** Anti-cheat signals (PRD §4.11), computed at duel end. Flags a result for review; never changes it. */
  integrity?: { me: IntegrityFlag; opponent: IntegrityFlag };
}

export type IntegrityReason = "fast_correct" | "accuracy_vs_rating" | "tab_switches";

export interface IntegrityFlag {
  suspicious: boolean;
  reasons: IntegrityReason[];
}

// ---------- Rematch (after `duel.end`) ----------
// Either player sends `rematch.request`; the other gets `rematch.offered` and answers with
// `rematch.accept` / `rematch.decline`. On accept (or when both requested) the server starts a new
// duel and sends `match.found` to both. Vs a bot the bot accepts at once. Offers expire 2 min after the duel.

export interface RematchPayload {
  /** The duel that just ended. */
  duelId: string;
}

export interface RematchOfferedPayload {
  duelId: string;
  from: PlayerSummary;
}

export interface RematchDeclinedPayload {
  duelId: string;
  reason: "declined" | "expired" | "unavailable";
}

// ---------- Friend challenge via link `/d/:code` ----------
// REST: POST /api/challenges {subjectId, mode, rated} → ChallengeInfo; GET /api/challenges/:code → ChallengeInfo.
// The challenger opens the duel page and sends `challenge.wait`; the friend sends `challenge.accept`;
// both then receive `match.found`. Failures come back as `challenge.error`.

export type ChallengeStatus = "open" | "accepted" | "expired" | "cancelled";

export interface ChallengeInfo {
  code: string;
  subjectId: string;
  mode: DuelMode;
  rated: boolean;
  totalQuestions: number;
  status: ChallengeStatus;
  /** Epoch ms. */
  expiresAt: number;
  from: PlayerSummary;
  /** True when the viewer created this challenge. */
  isMine: boolean;
}

export interface ChallengeCodePayload {
  code: string;
}

export type ChallengeErrorReason = "not_found" | "expired" | "used" | "cancelled" | "own" | "not_owner" | "host_offline" | "busy";

export interface ChallengeErrorPayload {
  code: string;
  reason: ChallengeErrorReason;
}

export interface ServerToClientEvents {
  "match.found": (p: MatchFoundPayload) => void;
  "duel.countdown": (p: CountdownPayload) => void;
  "question.show": (p: QuestionShowPayload) => void;
  "opponent.answered": (p: OpponentAnsweredPayload) => void;
  "question.result": (p: QuestionResultPayload) => void;
  "reaction.send": (p: ReactionPayload) => void;
  "duel.end": (p: DuelEndPayload) => void;
  "player.disconnected": (p: { waitSeconds: number }) => void;
  "player.reconnected": () => void;
  "rematch.offered": (p: RematchOfferedPayload) => void;
  "rematch.declined": (p: RematchDeclinedPayload) => void;
  "challenge.error": (p: ChallengeErrorPayload) => void;
}

export interface ClientToServerEvents {
  "queue.join": (p: QueueJoinPayload) => void;
  "queue.leave": () => void;
  "answer.submit": (p: AnswerSubmitPayload) => void;
  "reaction.send": (p: { code: ReactionCode }) => void;
  "client.focus_lost": (p: { at: number }) => void;
  "duel.resign": () => void;
  "rematch.request": (p: RematchPayload) => void;
  "rematch.accept": (p: RematchPayload) => void;
  "rematch.decline": (p: RematchPayload) => void;
  "challenge.wait": (p: ChallengeCodePayload) => void;
  "challenge.accept": (p: ChallengeCodePayload) => void;
}
