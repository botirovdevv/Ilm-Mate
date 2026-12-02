// Mirror of backend/src/db/bank (keep in sync; the DB is the source of truth in real mode).
// Helpers for the seed question bank. Every question carries its content-strategy fields (PRD §5.5):
// origin (verified), licence and the source it is based on.
import type { Question, QuestionSource } from "@/lib/types/domain";

/** Deterministically rotates options per question so the answer isn't always "A". */
export function shuffled(id: string, options: string[], correct: number, notes?: Record<string, string>) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const shift = h % options.length;
  const order = options.map((_, i) => (i + shift) % options.length);
  const letter = (i: number) => String.fromCharCode(97 + i);
  const newIndexOf = (orig: number) => order.indexOf(orig);
  return {
    options: order.map((orig, i) => ({ id: letter(i), text: options[orig] })),
    correctAnswer: [letter(newIndexOf(correct))],
    distractorNotes: notes
      ? Object.fromEntries(Object.entries(notes).map(([k, v]) => [letter(newIndexOf(k.charCodeAt(0) - 97)), v]))
      : undefined,
  };
}

const AVG = { easy: 30, medium: 40, hard: 55 } as const;
const LABEL = (r: number): Question["difficultyLabel"] => (r < 1100 ? "easy" : r < 1330 ? "medium" : "hard");

/**
 * One MCQ. `correct` = index in `options` (the original order); options are rotated per id.
 * Difficulty label is derived from the rating: < 1100 easy, < 1330 medium, else hard.
 */
export const mk =
  (source: QuestionSource) =>
  (id: string, topic: string, stem: string, options: string[], correct: number, explanation: string, rating = 1200, notes?: Record<string, string>): Question => {
    const label = LABEL(rating);
    return {
      id,
      type: "mcq",
      stem,
      topic,
      difficultyLabel: label,
      difficultyRating: rating,
      avgTimeSec: AVG[label],
      ...shuffled(id, options, correct, notes),
      explanation,
      source,
    };
  };

// ---- Sources (licence + where the facts / problem types come from) ----
export const SRC = {
  algebra: { origin: "verified", license: "CC BY 4.0", sourceName: "Mavzu: OpenStax, Algebra and Trigonometry 2e", sourceUrl: "https://openstax.org/details/books/algebra-and-trigonometry-2e" },
  calculus: { origin: "verified", license: "CC BY 4.0", sourceName: "Mavzu: OpenStax, Calculus Volume 1", sourceUrl: "https://openstax.org/details/books/calculus-volume-1" },
  stats: { origin: "verified", license: "CC BY 4.0", sourceName: "Mavzu: OpenStax, Introductory Statistics 2e", sourceUrl: "https://openstax.org/details/books/introductory-statistics-2e" },
  physics: { origin: "verified", license: "CC BY 4.0", sourceName: "Mavzu: OpenStax, College Physics 2e", sourceUrl: "https://openstax.org/details/books/college-physics-2e" },
  imlo: { origin: "verified", license: "Public domain", sourceName: "O‘zbek tilining asosiy imlo qoidalari (VM qarori, 24.08.1995, 339-son)", sourceUrl: "https://lex.uz/docs/1625271" },
  onaTili: { origin: "verified", license: "Ilm-Mate", sourceName: "Umumta’lim maktablari ona tili dasturi asosida (Ilm-Mate tuzgan)" },
  chemistry: { origin: "verified", license: "CC BY 4.0", sourceName: "Mavzu: OpenStax, Chemistry 2e", sourceUrl: "https://openstax.org/details/books/chemistry-2e" },
  biology: { origin: "verified", license: "CC BY 4.0", sourceName: "Mavzu: OpenStax, Biology 2e", sourceUrl: "https://openstax.org/details/books/biology-2e" },
  english: { origin: "verified", license: "Ilm-Mate", sourceName: "CEFR (Council of Europe) A2–C1 deskriptorlari asosida, Milliy sertifikat formatida (Ilm-Mate tuzgan)", sourceUrl: "https://www.coe.int/en/web/common-european-framework-reference-languages" },
  sat: { origin: "verified", license: "Ilm-Mate", sourceName: "Digital SAT spetsifikatsiyasi asosida original savollar (Ilm-Mate tuzgan; College Board savollari emas)", sourceUrl: "https://satsuite.collegeboard.org/sat/whats-on-the-test" },
  milliy: { origin: "verified", license: "Ilm-Mate", sourceName: "Milliy sertifikat test spetsifikatsiyasi formatida (Ilm-Mate tuzgan)", sourceUrl: "https://uzbmb.uz" },
  dtm: { origin: "verified", license: "Ilm-Mate", sourceName: "BMBA (DTM) abituriyent testi formatida original savollar (Ilm-Mate tuzgan)", sourceUrl: "https://uzbmb.uz" },
} satisfies Record<string, QuestionSource>;

/** History facts checked against Wikipedia (CC BY-SA 4.0). */
export const wiki = (title: string): QuestionSource => ({
  origin: "verified",
  license: "CC BY-SA 4.0",
  sourceName: `Vikipediya: ${title.replace(/_/g, " ")}`,
  sourceUrl: `https://en.wikipedia.org/wiki/${title}`,
});
