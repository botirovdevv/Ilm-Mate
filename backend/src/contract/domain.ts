// Domain types — PRD §3.4 (questions) and §9.2 (tables). Shared contract with backend.

export type Locale = "uz" | "ru" | "en";
export type DuelMode = "bullet" | "blitz" | "rapid" | "daily";
export type QuestionType = "mcq" | "multi" | "numeric" | "true_false" | "fill";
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
  topic: string;
  difficultyLabel: DifficultyLabel;
}

/** Full question, revealed after it closes (review). */
export interface Question extends PublicQuestion {
  correctAnswer: string[]; // option ids, or the numeric/text value
  tolerance?: number;
  explanation: string;
  distractorNotes?: Record<string, string>;
  difficultyRating: number;
  avgTimeSec: number;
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
