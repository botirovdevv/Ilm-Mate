// AI Notebook (PRD §6.7): access rules, DTOs, ingestion (extract → chunk → embed), retrieval (pgvector or keyword),
// grounded answers with citations, and quiz generation. Routes: src/routes/notebooks.ts.
import { randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db, pool, schema } from "../db/index.js";
import { config } from "../config.js";
import { aiEnabled, answerFromPassages, embedTexts, generateQuiz } from "../ai/openai.js";
import { toFull } from "../realtime/data.js";
import { friendIds } from "../routes/social.js";
import { chunkText, extract, ExtractError, type Extracted } from "./extract.js";
import type { DifficultyLabel, Question } from "../contract/domain.js";
import type {
  NotebookAnswer,
  NotebookAnswerPart,
  NotebookAskKind,
  NotebookCitation,
  NotebookInfo,
  NotebookQuizInfo,
  NotebookSourceInfo,
  NotebookSourceKind,
  NotebookUsage,
  NotebookVisibility,
} from "../contract/events.js";

const N = schema.notebooks;
const S = schema.notebookSources;
const C = schema.notebookChunks;
const Q = schema.notebookQuizzes;
type NotebookRow = typeof N.$inferSelect;
type SourceRow = typeof S.$inferSelect;
type QuizRow = typeof Q.$inferSelect;

export const MB = 1024 * 1024;
export const uploadRoot = path.resolve(config.UPLOAD_DIR);
export const filePathOf = (rel: string) => path.join(uploadRoot, rel);
export const SUBJECT_COLORS: Record<string, string> = { math: "#79c04a", physics: "#6aa6ff", uzlang: "#e3a540", history: "#c58af9" };
const SUBJECT_NAMES: Record<string, string> = { math: "Matematika", physics: "Fizika", uzlang: "Ona tili", history: "Tarix" };

export const NO_INFO = "Yuklangan materiallarda bu haqida ma’lumot yo‘q.";
export const NO_SOURCES = "Hech qaysi manba hisobga olinmagan. Chap paneldan kamida bitta manbani belgilang.";

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    public extra: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

// ---------- Access ----------

/** The notebook if `viewerId` may read it (owner, public, or friends-only and a friend of the owner); write = owner only. */
export async function notebookFor(viewerId: string, id: string, write = false): Promise<NotebookRow> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, "not_found");
  const nb = await db.query.notebooks.findFirst({ where: eq(N.id, id) });
  if (!nb) throw new HttpError(404, "not_found");
  if (nb.ownerId === viewerId) return nb;
  const visible = nb.visibility === "public" || (nb.visibility === "friends" && (await friendIds(viewerId)).includes(nb.ownerId));
  if (!visible) throw new HttpError(404, "not_found");
  if (write) throw new HttpError(403, "forbidden");
  return nb;
}

export const touch = (id: string) => db.update(N).set({ updatedAt: new Date() }).where(eq(N.id, id));

// ---------- DTOs ----------

export const sourceInfo = (s: SourceRow): NotebookSourceInfo => ({
  id: s.id,
  name: s.name,
  kind: s.kind,
  mime: s.mime,
  sizeBytes: s.sizeBytes,
  pages: s.pages,
  chars: s.chars,
  chunks: s.chunks,
  status: s.status,
  error: s.error,
  included: s.included,
  createdAt: s.createdAt.getTime(),
});

export const quizInfo = (q: QuizRow): NotebookQuizInfo => ({
  id: q.id,
  title: q.title,
  source: q.source,
  level: q.level,
  questions: q.questions,
  createdAt: q.createdAt.getTime(),
});

/** Full NotebookInfo for each row (sources oldest first, quizzes newest first), in the given order. */
export async function notebookInfos(rows: NotebookRow[], viewerId: string): Promise<NotebookInfo[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const [sources, quizzes, owners] = await Promise.all([
    db.select().from(S).where(inArray(S.notebookId, ids)).orderBy(asc(S.createdAt), asc(S.id)),
    db.select().from(Q).where(inArray(Q.notebookId, ids)).orderBy(desc(Q.createdAt)),
    db
      .select({ id: schema.users.id, username: schema.users.username, name: schema.users.name, avatarColor: schema.users.avatarColor })
      .from(schema.users)
      .where(inArray(schema.users.id, [...new Set(rows.map((r) => r.ownerId))])),
  ]);
  const owner = new Map(owners.map((o) => [o.id, o]));
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    subjectId: r.subjectId,
    color: r.color,
    visibility: r.visibility as NotebookVisibility,
    owner: owner.get(r.ownerId) ?? { id: r.ownerId, username: "", name: "", avatarColor: "#3f8a24" },
    isMine: r.ownerId === viewerId,
    sources: sources.filter((s) => s.notebookId === r.id).map(sourceInfo),
    quizzes: quizzes.filter((q) => q.notebookId === r.id).map(quizInfo),
    createdAt: r.createdAt.getTime(),
    updatedAt: r.updatedAt.getTime(),
  }));
}

export async function notebookInfo(row: NotebookRow, viewerId: string) {
  return (await notebookInfos([row], viewerId))[0];
}

// ---------- Quota ----------

export async function usedBytes(userId: string, exec: Pick<typeof db, "select"> = db): Promise<number> {
  const [r] = await exec.select({ n: sql<string>`coalesce(sum(${S.sizeBytes}), 0)` }).from(S).where(eq(S.ownerId, userId));
  return Number(r?.n ?? 0);
}

export async function usage(userId: string): Promise<NotebookUsage> {
  return {
    usedBytes: await usedBytes(userId),
    quotaBytes: Math.round(config.UPLOAD_QUOTA_MB * MB),
    maxFileBytes: Math.round(config.UPLOAD_MAX_MB * MB),
    maxSources: config.NOTEBOOK_MAX_SOURCES,
  };
}

/**
 * Inserts a `processing` source after checking (under a lock on the owner's user row, so parallel uploads can't
 * both slip past) the per-notebook source limit and the owner's storage quota.
 */
export async function reserveSource(input: {
  notebookId: string;
  ownerId: string;
  name: string;
  kind: NotebookSourceKind;
  mime: string;
  sizeBytes: number;
  filePath: string | null;
}): Promise<SourceRow> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT id FROM users WHERE id = ${input.ownerId} FOR UPDATE`);
    const [cnt] = await tx.select({ n: sql<number>`count(*)::int` }).from(S).where(eq(S.notebookId, input.notebookId));
    if ((cnt?.n ?? 0) >= config.NOTEBOOK_MAX_SOURCES) throw new HttpError(409, "too_many_sources", { maxSources: config.NOTEBOOK_MAX_SOURCES });
    const used = await usedBytes(input.ownerId, tx);
    const quota = Math.round(config.UPLOAD_QUOTA_MB * MB);
    if (used + input.sizeBytes > quota) throw new HttpError(413, "quota_exceeded", { usedBytes: used, quotaBytes: quota });
    const [row] = await tx.insert(S).values({ ...input, status: "processing" }).returning();
    return row;
  });
}

// ---------- Ingestion ----------

/** Extract → chunk → (embed) → store chunks; marks the source ready or error. Failed uploads lose their file. */
export async function ingest(src: SourceRow, data: Buffer | string): Promise<SourceRow> {
  let ex: Extracted;
  try {
    ex = await extract(src.kind, data, src.mime);
  } catch (e) {
    const message = e instanceof ExtractError ? e.message : "Faylni o‘qib bo‘lmadi";
    if (!(e instanceof ExtractError)) console.error("notebook extract:", e);
    if (src.filePath) await rm(filePathOf(src.filePath), { force: true });
    const [row] = await db.update(S).set({ status: "error", error: message, filePath: null, sizeBytes: 0 }).where(eq(S.id, src.id)).returning();
    return row;
  }
  const chunks = chunkText(ex.segments);
  let vectors: number[][] = [];
  if (aiEnabled()) {
    try {
      vectors = await embedTexts(chunks.map((c) => c.text));
    } catch (e) {
      console.warn("embeddings failed, keyword search only for this source:", (e as Error).message);
    }
  }
  await db.transaction(async (tx) => {
    for (let i = 0; i < chunks.length; i += 200) {
      await tx.insert(C).values(
        chunks.slice(i, i + 200).map((c, k) => ({
          sourceId: src.id,
          notebookId: src.notebookId,
          idx: c.idx,
          page: c.page,
          text: c.text,
          embedding: vectors[i + k] ?? null,
        })),
      );
    }
  });
  const [row] = await db
    .update(S)
    .set({ status: "ready", error: null, pages: ex.pages, chars: ex.chars, chunks: chunks.length })
    .where(eq(S.id, src.id))
    .returning();
  await touch(src.notebookId);
  return row;
}

export async function ensureUserDir(userId: string) {
  const dir = path.join(uploadRoot, userId);
  await mkdir(dir, { recursive: true });
  return dir;
}

/** Sources left `processing` by a crash / restart can't finish any more. */
export async function recoverStuckSources() {
  await db.update(S).set({ status: "error", error: "Qayta ishlash to‘xtab qoldi — faylni qayta yuklang" }).where(eq(S.status, "processing"));
}

export async function deleteSourceFiles(rows: { filePath: string | null }[]) {
  await Promise.all(rows.filter((r) => r.filePath).map((r) => rm(filePathOf(r.filePath!), { force: true })));
}

// ---------- Retrieval ----------

interface Hit {
  chunkId: string;
  sourceId: string;
  sourceName: string;
  page: number | null;
  text: string;
  score: number;
}

const STOP = new Set([
  "va", "bu", "nima", "qanday", "nega", "uchun", "bilan", "haqida", "menga", "mumkin", "qilib", "ham", "bir", "edi",
  "the", "and", "what", "how", "why", "kerak", "deb", "yoki", "lekin", "agar", "shu", "unda", "qaysi", "nimaga",
  "tushuntir", "sodda", "misol", "keltir", "qadamma", "qadam", "yech", "asosiy", "formulalar", "iltimos", "ber", "aytib",
  "for", "are", "this", "that", "with", "does", "from", "about", "explain",
]);
const APOS = /[‘’ʻʼ`']/g;
const norm = (s: string) => s.toLowerCase().replace(APOS, "").replace(/[^\p{L}\p{N}\s=]/gu, " ");
const stemOf = (t: string) => t.slice(0, Math.max(4, Math.min(6, t.length - 1)));

export function queryTerms(q: string) {
  return [...new Set(norm(q).split(/\s+/).filter((w) => w.length >= 3 && !STOP.has(w)))];
}

/** Keyword relevance: each query term whose stem starts a word scores 1 (2 for long terms) + 0.1 per extra occurrence. */
function keywordScore(text: string, terms: string[], preferFormulas: boolean) {
  const words = norm(text).split(/\s+/);
  let score = 0;
  for (const t of terms) {
    const stem = stemOf(t);
    const n = words.filter((w) => w.startsWith(stem)).length;
    if (n) score += (t.length > 5 ? 2 : 1) + Math.min(n - 1, 5) * 0.1;
  }
  if (preferFormulas && score > 0 && text.includes("=")) score += 1;
  return score;
}

/** The sentence(s) of a chunk that best match the query, up to ~320 chars (used for citations and the fallback answer). */
export function excerpt(text: string, terms: string[], preferFormulas = false) {
  const sentences = text.split(/(?<=[.!?…])\s+/).map((s) => s.trim()).filter(Boolean);
  if (!sentences.length) return text.slice(0, 320);
  let best = 0;
  let bestScore = -1;
  sentences.forEach((s, i) => {
    const sc = keywordScore(s, terms, preferFormulas) + (preferFormulas && s.includes("=") ? 0.5 : 0);
    if (sc > bestScore) (best = i), (bestScore = sc);
  });
  let out = sentences[best];
  for (let k = best + 1; k < sentences.length && out.length + sentences[k].length < 320; k++) out += " " + sentences[k];
  return out.length > 360 ? out.slice(0, 357) + "…" : out;
}

async function vectorSearch(notebookId: string, question: string, k: number): Promise<Hit[] | null> {
  const { rows: has } = await pool.query(
    `SELECT 1 FROM notebook_chunks c JOIN notebook_sources s ON s.id = c.source_id
     WHERE c.notebook_id = $1 AND s.included AND s.status = 'ready' AND c.embedding IS NOT NULL LIMIT 1`,
    [notebookId],
  );
  if (!has.length) return null;
  let vec: number[] | undefined;
  try {
    [vec] = await embedTexts([question]);
  } catch (e) {
    console.warn("query embedding failed, keyword search:", (e as Error).message);
    return null;
  }
  if (!vec) return null;
  const { rows } = await pool.query<{ id: string; source_id: string; name: string; page: number | null; text: string; score: number }>(
    `SELECT c.id, c.source_id, s.name, c.page, c.text, 1 - (c.embedding <=> $2::vector) AS score
     FROM notebook_chunks c JOIN notebook_sources s ON s.id = c.source_id
     WHERE c.notebook_id = $1 AND s.included AND s.status = 'ready' AND c.embedding IS NOT NULL
     ORDER BY c.embedding <=> $2::vector LIMIT $3`,
    [notebookId, `[${vec.join(",")}]`, k],
  );
  return rows.map((r) => ({ chunkId: r.id, sourceId: r.source_id, sourceName: r.name, page: r.page, text: r.text, score: Number(r.score) }));
}

async function keywordSearch(notebookId: string, question: string, k: number, preferFormulas: boolean): Promise<Hit[]> {
  const terms = queryTerms(question);
  const patterns = terms.map((t) => `%${stemOf(t).replace(/[\\%_]/g, (c) => "\\" + c)}%`);
  if (preferFormulas) patterns.push("%=%");
  if (!patterns.length) return [];
  // Prefilter in SQL (apostrophes stripped like `norm`), score in JS. Ties: older source first, then position.
  const { rows } = await pool.query<{ id: string; source_id: string; name: string; page: number | null; text: string }>(
    `SELECT c.id, c.source_id, s.name, c.page, c.text
     FROM notebook_chunks c JOIN notebook_sources s ON s.id = c.source_id
     WHERE c.notebook_id = $1 AND s.included AND s.status = 'ready'
       AND regexp_replace(lower(c.text), '[‘’ʻʼ''\`]', '', 'g') LIKE ANY($2::text[])
     ORDER BY s.created_at, s.id, c.idx LIMIT 500`,
    [notebookId, patterns],
  );
  return rows
    .map((r, order) => ({ r, order, score: keywordScore(r.text, terms, preferFormulas) || (preferFormulas && r.text.includes("=") ? 0.5 : 0) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, k)
    .map(({ r, score }) => ({ chunkId: r.id, sourceId: r.source_id, sourceName: r.name, page: r.page, text: r.text, score: Math.round(score * 100) / 100 }));
}

// ---------- Ask ----------

const INTRO: Record<NotebookAskKind, string> = {
  plain: "Manbalaringizga ko‘ra:",
  simple: "Sodda qilib aytganda, materiallarda shunday deyilgan:",
  example: "Manbalardagi misollarga qarang:",
  steps: "Qadamma-qadam (manbalar asosida):",
  formulas: "Manbalarda uchragan asosiy formulalar:",
};

export async function ask(nb: NotebookRow, question: string, kind: NotebookAskKind, tutor: boolean): Promise<NotebookAnswer> {
  const [inc] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(S)
    .where(and(eq(S.notebookId, nb.id), eq(S.included, true), eq(S.status, "ready")));
  if (!inc?.n) return { parts: [{ text: NO_SOURCES }], citations: [], source: "fallback", retrieval: "none" };

  const preferFormulas = kind === "formulas" || kind === "steps";
  const k = tutor ? 3 : 4;
  let retrieval: NotebookAnswer["retrieval"] = "keyword";
  let hits: Hit[] | null = aiEnabled() ? await vectorSearch(nb.id, question, k) : null;
  if (hits?.length) retrieval = "vector";
  else hits = await keywordSearch(nb.id, question, k, preferFormulas);
  if (!hits.length) return { parts: [{ text: NO_INFO }], citations: [], source: "fallback", retrieval };

  const terms = queryTerms(question);
  const citations: NotebookCitation[] = hits.map((h, i) => ({
    n: i + 1,
    sourceId: h.sourceId,
    sourceName: h.sourceName,
    chunkId: h.chunkId,
    page: h.page,
    excerpt: excerpt(h.text, terms, preferFormulas),
    score: h.score,
  }));

  const ai = await answerFromPassages(
    question,
    hits.map((h, i) => ({ n: i + 1, text: h.text, source: h.sourceName, page: h.page })),
    kind,
    tutor,
    NO_INFO,
  );
  if (ai) return { parts: ai, citations, source: "ai", retrieval };
  return { parts: fallbackAnswer(citations, kind, tutor), citations, source: "fallback", retrieval };
}

/** Deterministic answer (no AI): the best passages, quoted with their citation numbers. */
function fallbackAnswer(citations: NotebookCitation[], kind: NotebookAskKind, tutor: boolean): NotebookAnswerPart[] {
  if (tutor) {
    const c = citations[0];
    return [
      { text: "Keling, javobni birga topamiz. Avval manbadagi shu jumlaga e’tibor bering:" },
      { text: `«${c.excerpt}»`, cite: c.n },
      { text: "Sizningcha, bu qoidani savolingizga qanday qo‘llash mumkin? Birinchi qadamni o‘zingiz yozib ko‘ring — men tekshirib beraman." },
    ];
  }
  const seen = new Set<string>();
  const parts: NotebookAnswerPart[] = [{ text: INTRO[kind] }];
  citations
    .filter((c) => (seen.has(c.excerpt) ? false : (seen.add(c.excerpt), true)))
    .slice(0, 3)
    .forEach((c, i) => parts.push({ text: kind === "steps" ? `${i + 1}-qadam. ${c.excerpt}` : c.excerpt, cite: c.n }));
  return parts;
}

// ---------- Quiz ----------

/** Up to ~12k chars spread evenly over the included sources' chunks (the AI prompt budget). */
async function quizSourceText(notebookId: string) {
  const { rows } = await pool.query<{ text: string }>(
    `SELECT c.text FROM notebook_chunks c JOIN notebook_sources s ON s.id = c.source_id
     WHERE c.notebook_id = $1 AND s.included AND s.status = 'ready' ORDER BY s.created_at, s.id, c.idx`,
    [notebookId],
  );
  const budget = 12_000;
  const total = rows.reduce((n, r) => n + r.text.length, 0);
  if (total <= budget) return rows.map((r) => r.text).join("\n\n");
  const step = total / budget;
  const picked: string[] = [];
  let used = 0;
  for (let i = 0; i < rows.length && used < budget; i += Math.max(1, Math.round(step))) {
    picked.push(rows[i].text);
    used += rows[i].text.length;
  }
  return picked.join("\n\n");
}

export async function makeQuiz(nb: NotebookRow, count: number, level?: DifficultyLabel): Promise<NotebookQuizInfo> {
  const [inc] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(S)
    .where(and(eq(S.notebookId, nb.id), eq(S.included, true), eq(S.status, "ready")));
  if (!inc?.n) throw new HttpError(409, "no_sources");

  const id = randomUUID();
  let source: "ai" | "bank" = "ai";
  let questions: Question[] = [];
  if (aiEnabled()) {
    try {
      const generated = await generateQuiz(await quizSourceText(nb.id), count, SUBJECT_NAMES[nb.subjectId] ?? nb.subjectId, level);
      questions = generated.map((g, i) => {
        const letters = ["a", "b", "c", "d"];
        return {
          id: `nbq-${id.slice(0, 8)}-${i + 1}`,
          type: "mcq",
          stem: g.stem,
          options: g.options.map((text, k) => ({ id: letters[k], text: String(text) })),
          topic: g.topic || nb.title,
          difficultyLabel: level ?? "medium",
          correctAnswer: [letters[g.correct]],
          explanation: g.explanation ?? "",
          difficultyRating: { easy: 1000, medium: 1200, hard: 1450 }[level ?? "medium"],
          avgTimeSec: 45,
          source: { origin: "ai", license: "Shaxsiy foydalanish", sourceName: nb.title },
        } satisfies Question;
      });
    } catch (e) {
      console.warn("notebook quiz AI failed, bank fallback:", (e as Error).message);
    }
  }
  if (!questions.length) {
    // Same fallback as POST /ai/quiz: approved bank questions of the notebook's subject (preferring the level).
    source = "bank";
    const base = and(eq(schema.questions.subjectId, nb.subjectId), eq(schema.questions.status, "approved"));
    const rows = await db
      .select()
      .from(schema.questions)
      .where(base)
      .orderBy(level ? sql`(${schema.questions.difficultyLabel} = ${level}) DESC` : sql`1`, sql`random()`)
      .limit(count);
    questions = rows.map(toFull);
  }
  if (!questions.length) throw new HttpError(409, "no_questions");
  const [row] = await db
    .insert(Q)
    .values({ id, notebookId: nb.id, title: `${nb.title} · ${questions.length} savol`, source, level: level ?? null, questions })
    .returning();
  await touch(nb.id);
  return quizInfo(row);
}

// ---------- Copy ----------

/** Copies a readable notebook into a new private one of `userId`: ready sources + chunks (no files), no quizzes. */
export async function copyNotebook(nb: NotebookRow, userId: string): Promise<NotebookRow> {
  const sources = await db.select().from(S).where(and(eq(S.notebookId, nb.id), eq(S.status, "ready"))).orderBy(asc(S.createdAt), asc(S.id));
  const need = sources.reduce((n, s) => n + s.chars, 0);
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`);
    const used = await usedBytes(userId, tx);
    const quota = Math.round(config.UPLOAD_QUOTA_MB * MB);
    if (used + need > quota) throw new HttpError(413, "quota_exceeded", { usedBytes: used, quotaBytes: quota });
    const [copy] = await tx
      .insert(N)
      .values({ ownerId: userId, title: `${nb.title} (nusxa)`.slice(0, 120), subjectId: nb.subjectId, color: nb.color, visibility: "private" })
      .returning();
    for (const s of sources) {
      const [ns] = await tx
        .insert(S)
        .values({
          notebookId: copy.id,
          ownerId: userId,
          name: s.name,
          kind: s.kind,
          mime: s.mime,
          sizeBytes: s.chars,
          filePath: null,
          pages: s.pages,
          chars: s.chars,
          chunks: s.chunks,
          status: "ready",
          included: s.included,
          createdAt: s.createdAt,
        })
        .returning();
      await tx.execute(sql`
        INSERT INTO notebook_chunks (source_id, notebook_id, idx, page, text, embedding)
        SELECT ${ns.id}, ${copy.id}, idx, page, text, embedding FROM notebook_chunks WHERE source_id = ${s.id}`);
    }
    return copy;
  });
}
