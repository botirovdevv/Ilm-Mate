"use client";

/**
 * AI Notebook helpers (PRD §6). Mock "AI" that only ever answers from the notebook's
 * included sources, plus generators for the Studio tools. Swap for real endpoints later.
 */
import { useSyncExternalStore } from "react";
import { useDb } from "@/mocks/db/store";
import { QUESTIONS_BY_SUBJECT, ALL_QUESTIONS } from "@/mocks/questions";
import { subjectById } from "@/mocks/db/content";
import type { GeneratedQuiz, Notebook, Source } from "@/mocks/db/world";
import type { Question } from "@/lib/types/domain";

/** True once the persisted mock DB has been read from localStorage (avoids flashing "not found"). */
export function useDbHydrated() {
  return useSyncExternalStore(
    (cb) => useDb.persist.onFinishHydration(cb),
    () => useDb.persist.hasHydrated(),
    () => false,
  );
}

export const shareCode = () => Math.random().toString(36).slice(2, 8).toUpperCase();

// ---------- PDF ----------
export const MAX_SOURCE_CHARS = 60_000;

/** Extracts text from the first `maxPages` pages of a PDF in the browser. */
export async function extractPdfText(file: File, maxPages = 30): Promise<{ pages: number; text: string }> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  const data = new Uint8Array(await file.arrayBuffer());
  const task = pdfjs.getDocument({ data });
  const doc = await task.promise;
  const n = Math.min(doc.numPages, maxPages);
  const chunks: string[] = [];
  for (let p = 1; p <= n; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const line = content.items
      .map((it) => ("str" in it ? it.str + (it.hasEOL ? "\n" : " ") : ""))
      .join("")
      .replace(/[ \t]+/g, " ");
    chunks.push(line.trim());
    if (chunks.join("\n").length > MAX_SOURCE_CHARS) break;
  }
  const pages = doc.numPages;
  void task.destroy();
  return { pages, text: chunks.join("\n\n").slice(0, MAX_SOURCE_CHARS) };
}

// ---------- Grounded mock assistant ----------

/** Seeded sources (and mock links) carry no extracted text — give them a subject corpus so the demo still answers. */
function mockCorpus(nb: Notebook, src: Source, index: number): string {
  const qs = QUESTIONS_BY_SUBJECT[nb.subjectId] ?? ALL_QUESTIONS;
  const offset = index % 2;
  return qs
    .filter((_, k) => (k + offset) % 2 === 0 || src.kind === "pdf")
    .map((q) => `${q.topic}. ${q.explanation}`)
    .join(" ");
}

export function sourceText(nb: Notebook, src: Source, index: number) {
  return src.text && src.text.trim().length > 0 ? src.text : mockCorpus(nb, src, index);
}

const STOP = new Set([
  "va", "bu", "nima", "qanday", "nega", "uchun", "bilan", "haqida", "menga", "mumkin", "qilib", "ham", "bir", "edi",
  "the", "and", "what", "how", "why", "kerak", "deb", "yoki", "lekin", "agar", "shu", "unda", "qaysi", "nimaga",
  "tushuntir", "sodda", "misol", "keltir", "qadamma", "qadam", "yech", "asosiy", "formulalar", "iltimos", "ber", "aytib",
]);

const norm = (s: string) => s.toLowerCase().replace(/[‘’ʻʼ`']/g, "").replace(/[^\p{L}\p{N}\s=]/gu, " ");

export function queryTerms(q: string) {
  return Array.from(new Set(norm(q).split(/\s+/).filter((w) => w.length >= 3 && !STOP.has(w))));
}

export interface Hit { sentence: string; cite: number; score: number }

/** Finds the sentences across included sources that best match the question. `cite` is the 1-based source index. */
export function findHits(nb: Notebook, question: string, opts: { limit?: number; preferFormulas?: boolean } = {}): Hit[] {
  const terms = queryTerms(question);
  const hits: Hit[] = [];
  nb.sources.forEach((src, i) => {
    if (!src.included || src.status !== "ready") return;
    const text = sourceText(nb, src, i);
    const sentences = text
      .replace(/\s+/g, " ")
      .split(/(?<=[.!?…])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 20 && s.length <= 420);
    for (const s of sentences) {
      const words = norm(s).split(/\s+/);
      let score = 0;
      for (const t of terms) {
        const stem = t.slice(0, Math.max(4, Math.min(6, t.length - 1)));
        if (words.some((w) => w.startsWith(stem))) score += t.length > 5 ? 2 : 1;
      }
      if (opts.preferFormulas && /=/.test(s)) score += terms.length ? 1 : 2;
      if (score > 0) hits.push({ sentence: s, cite: i + 1, score });
    }
  });
  hits.sort((a, b) => b.score - a.score);
  const seen = new Set<string>();
  return hits.filter((h) => (seen.has(h.sentence) ? false : (seen.add(h.sentence), true))).slice(0, opts.limit ?? 3);
}

export const NO_INFO = "Yuklangan materiallarda bu haqida ma’lumot yo‘q.";

export type PromptKind = "plain" | "simple" | "example" | "steps" | "formulas";
export interface AnswerPart { text: string; cite?: number }

export function groundedAnswer(nb: Notebook, question: string, kind: PromptKind, tutor: boolean): AnswerPart[] {
  const included = nb.sources.filter((s) => s.included && s.status === "ready");
  if (included.length === 0) return [{ text: "Hech qaysi manba hisobga olinmagan. Chap paneldan kamida bitta manbani belgilang." }];
  const hits = findHits(nb, question, { limit: kind === "steps" ? 3 : tutor ? 1 : 3, preferFormulas: kind === "formulas" || kind === "steps" });
  if (hits.length === 0) return [{ text: NO_INFO }];

  if (tutor) {
    const h = hits[0];
    return [
      { text: "Keling, javobni birga topamiz. Avval manbadagi shu jumlaga e’tibor bering:" },
      { text: `«${h.sentence}»`, cite: h.cite },
      { text: "Sizningcha, bu qoidani savolingizga qanday qo‘llash mumkin? Birinchi qadamni o‘zingiz yozib ko‘ring — men tekshirib beraman." },
    ];
  }
  const intro: Record<PromptKind, string> = {
    plain: "Manbalaringizga ko‘ra:",
    simple: "Sodda qilib aytganda, materiallarda shunday deyilgan:",
    example: "Manbalardagi misollarga qarang:",
    steps: "Qadamma-qadam (manbalar asosida):",
    formulas: "Manbalarda uchragan asosiy formulalar:",
  };
  const parts: AnswerPart[] = [{ text: intro[kind] }];
  hits.forEach((h, k) => parts.push({ text: kind === "steps" ? `${k + 1}-qadam. ${h.sentence}` : h.sentence, cite: h.cite }));
  return parts;
}

// ---------- Studio generators ----------
/** Questions of a generated quiz: carried on the quiz in real mode (AI-made ones aren't in the local bank), else by id. */
export function quizQuestions(quiz: GeneratedQuiz): Question[] {
  if (quiz.questions?.length) return quiz.questions;
  return quiz.questionIds.map((id) => ALL_QUESTIONS.find((q) => q.id === id)).filter(Boolean) as Question[];
}

export function notebookQuestions(nb: Notebook): Question[] {
  const carried = nb.quizzes.flatMap((q) => q.questions ?? []);
  if (carried.length >= 4) return Array.from(new Map(carried.map((q) => [q.id, q])).values());
  const ids = nb.quizzes.flatMap((q) => q.questionIds);
  const pool = QUESTIONS_BY_SUBJECT[nb.subjectId] ?? ALL_QUESTIONS;
  const fromQuizzes = ids.map((id) => pool.find((q) => q.id === id) ?? ALL_QUESTIONS.find((q) => q.id === id)).filter(Boolean) as Question[];
  const unique = Array.from(new Map(fromQuizzes.map((q) => [q.id, q])).values());
  return unique.length >= 4 ? unique : pool.slice(0, 8);
}

export interface SummaryBlock { heading: string; bullets: string[] }
export function makeSummary(nb: Notebook): SummaryBlock[] {
  const subject = subjectById(nb.subjectId);
  const qs = QUESTIONS_BY_SUBJECT[nb.subjectId] ?? [];
  return subject.sections.map((sec) => {
    const bullets = sec.topics.map((t) => {
      const q = qs.find((x) => x.topic === t.name);
      return q ? `**${t.name}** — ${q.explanation}` : `**${t.name}** — asosiy ta’riflar va ${t.questions} ta mashq savoli bo‘yicha takrorlang.`;
    });
    return { heading: sec.name, bullets };
  });
}

export function makeFormulas(nb: Notebook): { topic: string; tex: string }[] {
  const extra: Record<string, { topic: string; tex: string }[]> = {
    math: [
      { topic: "Kvadrat tenglama", tex: "$x_{1,2} = \\dfrac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$" },
      { topic: "Viyet teoremasi", tex: "$x_1 + x_2 = -\\dfrac{b}{a},\\quad x_1 x_2 = \\dfrac{c}{a}$" },
      { topic: "Logarifm", tex: "$\\log_a (xy) = \\log_a x + \\log_a y$" },
      { topic: "Arifmetik progressiya", tex: "$a_n = a_1 + (n-1)d,\\quad S_n = \\dfrac{(a_1 + a_n)n}{2}$" },
      { topic: "Trigonometriya", tex: "$\\sin^2 \\alpha + \\cos^2 \\alpha = 1$" },
    ],
    physics: [
      { topic: "Tekis tezlanuvchan harakat", tex: "$s = v_0 t + \\dfrac{a t^2}{2}$" },
      { topic: "Nyutonning II qonuni", tex: "$F = m a$" },
      { topic: "Kinetik energiya", tex: "$E_k = \\dfrac{m v^2}{2}$" },
      { topic: "Om qonuni", tex: "$I = \\dfrac{U}{R}$" },
      { topic: "Linza formulasi", tex: "$\\dfrac{1}{F} = \\dfrac{1}{d} + \\dfrac{1}{f}$" },
    ],
  };
  const fromQs = (QUESTIONS_BY_SUBJECT[nb.subjectId] ?? [])
    .flatMap((q) => (q.explanation.match(/\$[^$]*=[^$]*\$/g) ?? []).map((tex) => ({ topic: q.topic, tex })))
    .slice(0, 6);
  return [...(extra[nb.subjectId] ?? []), ...fromQs];
}

const GLOSSARY: Record<string, { term: string; def: string }[]> = {
  math: [
    { term: "Diskriminant", def: "$D = b^2 - 4ac$ — kvadrat tenglama ildizlari sonini aniqlaydigan ifoda." },
    { term: "Ildiz", def: "Tenglamani to‘g‘ri tenglikka aylantiradigan noma’lumning qiymati." },
    { term: "Logarifm", def: "$a$ sonini $x$ hosil qilish uchun ko‘tarish kerak bo‘lgan daraja ko‘rsatkichi." },
    { term: "Progressiya", def: "Har bir hadi oldingisidan bir xil qoida bo‘yicha hosil bo‘ladigan ketma-ketlik." },
    { term: "Funksiya", def: "Har bir $x$ ga yagona $y$ ni mos qo‘yuvchi qoida." },
    { term: "Hosila", def: "Funksiyaning o‘zgarish tezligi; grafikka urinma burchak koeffitsiyenti." },
  ],
  physics: [
    { term: "Tezlanish", def: "Tezlikning vaqt birligidagi o‘zgarishi, $a = \\Delta v / \\Delta t$." },
    { term: "Inersiya", def: "Jismning tinch yoki tekis harakat holatini saqlash xossasi." },
    { term: "Impuls", def: "Massa va tezlik ko‘paytmasi, $p = mv$." },
    { term: "Quvvat", def: "Vaqt birligida bajarilgan ish, $N = A / t$." },
    { term: "Qarshilik", def: "O‘tkazgichning tok o‘tishiga to‘sqinlik qilish xossasi (Om)." },
  ],
  uzlang: [
    { term: "Imlo", def: "So‘zlarni to‘g‘ri yozish qoidalari majmui." },
    { term: "Ot", def: "Shaxs, narsa yoki hodisani bildiruvchi mustaqil so‘z turkumi." },
    { term: "Fe’l", def: "Harakat yoki holatni bildiruvchi so‘z turkumi." },
    { term: "Ega", def: "Gapda kim? nima? so‘roqlariga javob bo‘ladigan bosh bo‘lak." },
    { term: "Kesim", def: "Ega haqida xabar beruvchi bosh bo‘lak." },
  ],
  history: [
    { term: "Sulola", def: "Hokimiyatni avloddan avlodga meros qilib boshqargan oila." },
    { term: "Xonlik", def: "Xon boshchiligidagi davlat (Buxoro, Xiva, Qo‘qon)." },
    { term: "Buyuk ipak yo‘li", def: "Sharq va G‘arbni bog‘lagan qadimgi savdo yo‘llari tarmog‘i." },
    { term: "Temuriylar", def: "Amir Temur asos solgan sulola (1370–1507)." },
    { term: "Mustaqillik", def: "O‘zbekiston 1991-yil 31-avgustda davlat mustaqilligini e’lon qildi." },
  ],
};
export const makeGlossary = (nb: Notebook) => GLOSSARY[nb.subjectId] ?? GLOSSARY.math;

// ---------- Public catalog ----------
export interface CatalogItem { id: string; title: string; subjectId: string; author: string; sources: number; quizzes: number; likes: number; uses: number }
export const STATIC_CATALOG: CatalogItem[] = [
  { id: "cat1", title: "DTM matematika — 50 ta formula", subjectId: "math", author: "Dilnoza Karimova", sources: 4, quizzes: 6, likes: 412, uses: 1873 },
  { id: "cat2", title: "Fizika: Elektr — to‘liq konspekt", subjectId: "physics", author: "Jasur Aliyev", sources: 3, quizzes: 3, likes: 238, uses: 964 },
  { id: "cat3", title: "Ona tili: imlo qoidalari 2027", subjectId: "uzlang", author: "Malika Yusupova", sources: 5, quizzes: 4, likes: 301, uses: 1210 },
];
