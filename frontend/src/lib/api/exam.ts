"use client";

/**
 * Full-format mock exams (client-side, from the mirrored bank):
 * - DTM (BMBA abituriyent testi): 3 mandatory subjects × 10 questions (1.1 points) + two specialty subjects × 30
 *   (3.1 and 2.1 points) = 90 questions, 3 hours, max 189.
 * - Milliy sertifikat: 45 tasks. Math follows the published structure (1–32 closed, 33–35 matching, 36–45 open with
 *   a/b parts); other subjects are 45 closed questions. The real result is a Rasch-scaled 75-point score that can't be
 *   reproduced here, so the score shown is a linear estimate (always labelled "taxminiy").
 */
import type { Question } from "@/lib/types/domain";
import { QUESTIONS_BY_SUBJECT } from "@/mocks/questions";
import { MILLIY_MATCH, MILLIY_OPEN } from "@/mocks/bank/exam-milliy";
import { MILLIY_HISTORY } from "@/mocks/bank/milliy";
import { rng } from "@/mocks/db/rng";

export type ExamKind = "dtm" | "milliy";

export interface ExamBlock {
  id: string;
  title: string;
  subjectId: string;
  /** Points for a fully correct question in this block. */
  weight: number;
  questions: Question[];
}

export interface Exam {
  kind: ExamKind;
  title: string;
  seconds: number;
  blocks: ExamBlock[];
  /** True when the subject's format details aren't published (shown as a note). */
  approximate?: boolean;
}

/** Answers by question id: mcq [optionId]; match one option id (or "") per left item; numeric [typed text]. */
export type ExamAnswers = Record<string, string[]>;

const shuffle = <T,>(arr: T[], seed = Math.random() * 1e9) => {
  const r = rng(Math.floor(seed));
  return [...arr].map((x) => ({ x, k: r() })).sort((a, b) => a.k - b.k).map((o) => o.x);
};

const mcqPool = (subjectId: string) => (QUESTIONS_BY_SUBJECT[subjectId] ?? []).filter((q) => q.type === "mcq");

// ---------- DTM ----------

export const DTM_MANDATORY = ["uzlang", "math", "history"] as const;
/** Subjects that can be chosen as specialty (mutaxassislik) blocks. */
export const DTM_SPECIALTY = ["math", "physics", "chemistry", "biology", "uzlang", "english", "history", "geography"];
export const DTM_SECONDS = 3 * 60 * 60;
export const DTM_MAX = 189;

const NAMES: Record<string, string> = {
  math: "Matematika", physics: "Fizika", uzlang: "Ona tili", history: "Tarix", english: "Ingliz tili",
  geography: "Geografiya", chemistry: "Kimyo", biology: "Biologiya",
};
export const examSubjectName = (id: string) => NAMES[id] ?? id;

export function buildDtmExam(first: string, second: string): Exam {
  const used = new Set<string>();
  const take = (subjectId: string, n: number, filter: (q: Question) => boolean = () => true) => {
    const picked = shuffle(mcqPool(subjectId).filter((q) => filter(q) && !used.has(q.id))).slice(0, n);
    for (const q of picked) used.add(q.id);
    return picked;
  };
  const worldHistory = new Set(MILLIY_HISTORY.map((q) => q.id));
  // Specialty blocks first, so a subject that is both mandatory and specialty never repeats a question.
  const s1 = take(first, 30);
  const s2 = take(second, 30);
  const mandatory: ExamBlock[] = [
    { id: "m-uzlang", title: "Ona tili (majburiy)", subjectId: "uzlang", weight: 1.1, questions: take("uzlang", 10) },
    { id: "m-math", title: "Matematika (majburiy)", subjectId: "math", weight: 1.1, questions: take("math", 10) },
    { id: "m-history", title: "O‘zbekiston tarixi (majburiy)", subjectId: "history", weight: 1.1, questions: take("history", 10, (q) => !worldHistory.has(q.id)) },
  ];
  return {
    kind: "dtm",
    title: `DTM · ${examSubjectName(first)} + ${examSubjectName(second)}`,
    seconds: DTM_SECONDS,
    blocks: [
      ...mandatory,
      { id: "s1", title: `${examSubjectName(first)} (1-fan)`, subjectId: first, weight: 3.1, questions: s1 },
      { id: "s2", title: `${examSubjectName(second)} (2-fan)`, subjectId: second, weight: 2.1, questions: s2 },
    ],
  };
}

// ---------- Milliy sertifikat ----------

export const MILLIY_SUBJECTS = ["math", "english", "history", "uzlang", "physics", "chemistry", "biology", "geography"];
const MILLIY_MINUTES: Record<string, number> = { math: 150, history: 90, uzlang: 180 };
export const milliyMinutes = (subjectId: string) => MILLIY_MINUTES[subjectId] ?? 150;
export const MILLIY_SCALE = 75;

/** Pairs the open tasks' a) and b) parts (ids `mso<n>a` / `mso<n>b`). */
function openTasks(count: number): Question[] {
  const ns = shuffle([...new Set(MILLIY_OPEN.map((q) => q.id.slice(0, -1)))]).slice(0, count);
  return ns.flatMap((n) => MILLIY_OPEN.filter((q) => q.id.slice(0, -1) === n).sort((a, b) => a.id.localeCompare(b.id)));
}

export function buildMilliyExam(subjectId: string): Exam {
  const seconds = milliyMinutes(subjectId) * 60;
  const name = examSubjectName(subjectId);
  if (subjectId === "math") {
    return {
      kind: "milliy",
      title: `Milliy sertifikat · ${name}`,
      seconds,
      blocks: [
        { id: "closed", title: "Yopiq testlar (1–32)", subjectId, weight: 1.3, questions: shuffle(mcqPool("math")).slice(0, 32) },
        { id: "match", title: "Moslashtirish (33–35)", subjectId, weight: 2.2, questions: shuffle(MILLIY_MATCH).slice(0, 3) },
        // Each open task (3.2) is two parts of 1.6.
        { id: "open", title: "Ochiq topshiriqlar (36–45, a/b)", subjectId, weight: 1.6, questions: openTasks(10) },
      ],
    };
  }
  return {
    kind: "milliy",
    title: `Milliy sertifikat · ${name}`,
    seconds,
    approximate: true,
    blocks: [{ id: "closed", title: "Yopiq testlar (1–45)", subjectId, weight: 1.3, questions: shuffle(mcqPool(subjectId)).slice(0, 45) }],
  };
}

// ---------- Grading ----------

/** "3/4", "-3", "0,5", "12 000", "−2" → number (null when it doesn't parse). */
export function parseNumber(raw: string): number | null {
  const s = raw.trim().replace(/[\s ]/g, "").replace(/−/g, "-").replace(/,/g, ".");
  if (!s) return null;
  const frac = /^(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)$/.exec(s);
  if (frac) {
    const den = Number(frac[2]);
    return den === 0 ? null : Number(frac[1]) / den;
  }
  return /^-?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : null;
}

/** Credit 0..1 for one question (matching gives partial credit per correct pair). */
export function credit(q: Question, answer: string[] | undefined): number {
  if (!answer?.length) return 0;
  if (q.type === "match") {
    const total = q.correctAnswer.length;
    return q.correctAnswer.filter((id, i) => answer[i] === id).length / total;
  }
  if (q.type === "numeric") {
    const got = parseNumber(answer[0] ?? "");
    const want = parseNumber(q.correctAnswer[0] ?? "");
    if (got === null || want === null) return 0;
    return Math.abs(got - want) <= (q.tolerance ?? 1e-6) + 1e-9 ? 1 : 0;
  }
  return answer[0] === q.correctAnswer[0] ? 1 : 0;
}

export const isAnswered = (q: Question, answer: string[] | undefined) =>
  !!answer && (q.type === "match" ? answer.some(Boolean) : q.type === "numeric" ? !!answer[0]?.trim() : !!answer[0]);

export interface BlockResult {
  block: ExamBlock;
  correct: number; // fully correct questions
  points: number;
  maxPoints: number;
}

export interface ExamResult {
  blocks: BlockResult[];
  points: number;
  maxPoints: number;
  correct: number;
  total: number;
  /** Milliy only: estimated 75-point score and grade. */
  scaled?: number;
  grade?: string;
}

const round1 = (x: number) => Math.round(x * 10) / 10;

export function milliyGrade(scaled: number): string {
  if (scaled >= 70) return "A+";
  if (scaled >= 65) return "A";
  if (scaled >= 60) return "B+";
  if (scaled >= 55) return "B";
  if (scaled >= 50) return "C+";
  if (scaled >= 46) return "C";
  return "—";
}

export function scoreExam(exam: Exam, answers: ExamAnswers): ExamResult {
  const blocks = exam.blocks.map((block) => {
    let points = 0;
    let correct = 0;
    for (const q of block.questions) {
      const c = credit(q, answers[q.id]);
      points += c * block.weight;
      if (c === 1) correct++;
    }
    return { block, correct, points: round1(points), maxPoints: round1(block.questions.length * block.weight) };
  });
  const points = round1(blocks.reduce((s, b) => s + b.points, 0));
  const maxPoints = round1(blocks.reduce((s, b) => s + b.maxPoints, 0));
  const result: ExamResult = {
    blocks,
    points,
    maxPoints,
    correct: blocks.reduce((s, b) => s + b.correct, 0),
    total: blocks.reduce((s, b) => s + b.block.questions.length, 0),
  };
  if (exam.kind === "milliy") {
    const scaled = round1(maxPoints ? (points / maxPoints) * MILLIY_SCALE : 0);
    result.scaled = scaled;
    result.grade = milliyGrade(scaled);
  }
  return result;
}

/** Human-readable correct answer (for the review list). */
export function correctAnswerText(q: Question): string {
  if (q.type === "numeric") return q.correctAnswer[0] ?? "";
  if (q.type === "match")
    return (q.matchLeft ?? []).map((l, i) => `${l} → ${q.options.find((o) => o.id === q.correctAnswer[i])?.text ?? "?"}`).join(";  ");
  return q.options.find((o) => o.id === q.correctAnswer[0])?.text ?? "";
}

export function givenAnswerText(q: Question, answer: string[] | undefined): string {
  if (!isAnswered(q, answer)) return "Javob berilmagan";
  if (q.type === "numeric") return answer![0];
  if (q.type === "match")
    return (q.matchLeft ?? []).map((l, i) => `${l} → ${q.options.find((o) => o.id === answer![i])?.text ?? "—"}`).join(";  ");
  return q.options.find((o) => o.id === answer![0])?.text ?? "";
}
