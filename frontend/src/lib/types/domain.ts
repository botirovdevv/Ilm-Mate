// Domain types — PRD §3.4 (questions) and §9.2 (tables). Shared contract with backend.

export type Locale = "uz" | "ru" | "en";
export type DuelMode = "bullet" | "blitz" | "rapid" | "daily";
export type QuestionType = "mcq" | "multi" | "numeric" | "true_false" | "fill" | "match";
export type DifficultyLabel = "easy" | "medium" | "hard";

export interface QuestionOption {
  id: string;
  text: string; // Markdown + LaTeX
}

/** Question as the client sees it during a duel — never contains the answer. */
export interface PublicQuestion {
  id: string;
  type: QuestionType;
  stem: string; // Markdown + LaTeX
  options: QuestionOption[];
  /** match: the left column (right column = options); correctAnswer then holds one option id per left item, in order. */
  matchLeft?: string[];
  topic: string;
  difficultyLabel: DifficultyLabel;
}

/**
 * Content strategy (PRD §5.5): where a question comes from.
 * verified = written or checked by teachers / moderators; ai = generated from a user's own source (never in rated
 * duels); community = sent by a user and approved by a moderator.
 */
export type QuestionOrigin = "verified" | "ai" | "community";

export interface QuestionSource {
  origin: QuestionOrigin;
  /** e.g. "CC BY 4.0", "Ilm-Mate". */
  license: string;
  /** Book / site / author the fact or problem is based on. */
  sourceName?: string;
  sourceUrl?: string;
}

/** Full question, revealed after it closes (review). */
export interface Question extends PublicQuestion {
  correctAnswer: string[]; // option ids, or the numeric/text value
  tolerance?: number;
  explanation: string;
  distractorNotes?: Record<string, string>;
  difficultyRating: number;
  avgTimeSec: number;
  source?: QuestionSource;
}

export interface PlayerSummary {
  id: string;
  username: string;
  name: string;
  avatarColor: string;
  rating: number;
  rd: number;
  region?: string;
  isBot?: boolean;
}

export interface Subject {
  id: string;
  name: string;
  track: string;
  emoji?: string;
}

export const MODE_CONFIG: Record<
  DuelMode,
  { questions: number; secondsPerQuestion: number }
> = {
  bullet: { questions: 5, secondsPerQuestion: 30 },
  blitz: { questions: 7, secondsPerQuestion: 60 },
  rapid: { questions: 10, secondsPerQuestion: 90 },
  daily: { questions: 10, secondsPerQuestion: 90 },
};
