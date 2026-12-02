// Builds a full question set: AI questions from source text, topped up with approved bank questions of the subject
// when the model returns fewer than asked (or AI is off). Used by the AI Notebook, POST /ai/quiz and AI drafts.
import { and, eq, notInArray, sql } from "drizzle-orm";
import { db, schema } from "../db/index.js";
import type { DifficultyLabel, Question } from "../contract/domain.js";
import { toFull } from "../realtime/data.js";
import { aiEnabled, generateQuiz, type GeneratedQuestion } from "./openai.js";

const LETTERS = ["a", "b", "c", "d"];
const RATING: Record<DifficultyLabel, number> = { easy: 1000, medium: 1200, hard: 1450 };

/** A model question → the app's Question shape (`idPrefix-1`, `-2`, …). */
export function generatedToQuestion(g: GeneratedQuestion, id: string, opts: { level?: DifficultyLabel; topic: string; sourceName: string }): Question {
  const label = opts.level ?? "medium";
  return {
    id,
    type: "mcq",
    stem: g.stem,
    options: g.options.map((text, k) => ({ id: LETTERS[k], text: String(text) })),
    topic: g.topic || opts.topic,
    difficultyLabel: label,
    correctAnswer: [LETTERS[g.correct]],
    explanation: g.explanation ?? "",
    difficultyRating: RATING[label],
    avgTimeSec: 45,
    source: { origin: "ai", license: "Shaxsiy foydalanish", sourceName: opts.sourceName },
  };
}

/** Random approved bank questions of a subject, preferring `level`, skipping `exclude` ids. */
export async function bankQuestions(subjectId: string, count: number, level?: DifficultyLabel, exclude: string[] = []): Promise<Question[]> {
  if (count <= 0) return [];
  const Qs = schema.questions;
  const rows = await db
    .select()
    .from(Qs)
    .where(and(eq(Qs.subjectId, subjectId), eq(Qs.status, "approved"), exclude.length ? notInArray(Qs.id, exclude) : undefined))
    .orderBy(level ? sql`(${Qs.difficultyLabel} = ${level}) DESC` : sql`1`, sql`random()`)
    .limit(count);
  return rows.map(toFull);
}

export interface BuiltQuiz {
  source: "ai" | "bank" | "mixed";
  questions: Question[];
}

/**
 * Exactly `count` questions when the bank allows it: AI first (when on and there is text), the rest from the bank.
 * AI failures never throw — they just mean more bank questions.
 */
export async function buildQuiz(opts: {
  sourceText: string;
  count: number;
  subjectId: string;
  subjectName: string;
  level?: DifficultyLabel;
  idPrefix: string;
  topic: string;
  sourceName: string;
}): Promise<BuiltQuiz> {
  let ai: Question[] = [];
  if (aiEnabled() && opts.sourceText.trim()) {
    try {
      const gen = await generateQuiz(opts.sourceText, opts.count, opts.subjectName, opts.level);
      ai = gen.map((g, i) => generatedToQuestion(g, `${opts.idPrefix}-${i + 1}`, opts));
    } catch (e) {
      console.warn("buildQuiz: AI failed, bank fallback:", (e as Error).message);
    }
  }
  const bank = await bankQuestions(opts.subjectId, opts.count - ai.length, opts.level);
  const questions = [...ai, ...bank];
  const source = !ai.length ? "bank" : bank.length ? "mixed" : "ai";
  return { source, questions };
}
