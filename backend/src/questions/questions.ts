// Community questions (PRD §5.5 content strategy). Three kinds of content:
//  - verified: platform bank + questions by teachers/moderators (checked by staff);
//  - ai: notebook quizzes (never stored here) and "AI bilan yaratish" drafts a user sent — those wait as origin "ai" and
//    become "community" when a moderator approves them (unreviewed AI questions never reach duels);
//  - community: sent by users, enters duels only after a moderator approves it (/mod → Savollar).
// Every question carries its licence and source.
import { randomBytes } from "node:crypto";
import { and, desc, eq, ne, sql } from "drizzle-orm";
import { db, schema } from "../db/index.js";
import type { MyQuestion, QuestionSubmitPayload } from "../contract/events.js";
import { HttpError } from "../notebooks/notebooks.js";

const Q = schema.questions;
const LETTERS = ["a", "b", "c", "d"];
const RATING = { easy: 1000, medium: 1200, hard: 1450 } as const;
/** Max open (pending) submissions per user. */
export const MAX_PENDING = 20;

/** Lower-case, no punctuation / spaces / apostrophe variants: catches the same question sent twice. */
export function normStem(s: string) {
  return s
    .toLowerCase()
    .replace(/[‘’ʻʼ`'"]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

const STAFF = new Set(["teacher", "moderator", "admin"]);

export async function submitQuestion(userId: string, p: QuestionSubmitPayload) {
  const user = await db.query.users.findFirst({ where: eq(schema.users.id, userId) });
  if (!user || user.role === "bot") throw new HttpError(401, "unauthorized");
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(Q).where(and(eq(Q.authorId, userId), eq(Q.status, "pending")));
  if (n >= MAX_PENDING) throw new HttpError(429, "too_many_pending", { max: MAX_PENDING });
  const opts = p.options.map((o) => o.trim());
  if (new Set(opts.map((o) => o.toLowerCase())).size !== 4) throw new HttpError(400, "duplicate_options");
  const key = normStem(p.stem);
  // Bank is small (thousands): compare normalized stems in JS.
  const stems = await db.select({ stem: Q.stem }).from(Q).where(and(eq(Q.subjectId, p.subjectId), ne(Q.status, "rejected")));
  if (stems.some((r) => normStem(r.stem) === key)) throw new HttpError(409, "duplicate_question");

  const staff = STAFF.has(user.role);
  // Staff (teachers, moderators, admins) add straight to the bank; everyone else waits for a moderator.
  const autoApprove = staff;
  const prefix = staff ? "t" : "c";
  const id = `${prefix}-${randomBytes(5).toString("hex")}`;
  const license = p.license === "CC BY 4.0" && !p.sourceName ? `CC BY 4.0 (muallif: @${user.username})` : p.license;
  const [row] = await db
    .insert(Q)
    .values({
      id,
      subjectId: p.subjectId,
      topic: p.topic.trim(),
      stem: p.stem.trim(),
      options: opts.map((text, i) => ({ id: LETTERS[i], text })),
      correctAnswer: [LETTERS[p.correct]],
      explanation: p.explanation.trim(),
      difficultyRating: RATING[p.difficulty],
      difficultyLabel: p.difficulty,
      source: staff ? "teacher" : "community",
      origin: staff ? "verified" : p.aiAssisted ? "ai" : "community",
      license,
      sourceName: p.sourceName?.trim() || null,
      sourceUrl: p.sourceUrl?.trim() || null,
      authorId: userId,
      status: autoApprove ? "approved" : "pending",
      reviewedBy: autoApprove ? userId : null,
      reviewedAt: autoApprove ? new Date() : null,
    })
    .returning();
  return toMine(row);
}

function toMine(q: typeof Q.$inferSelect): MyQuestion {
  return {
    id: q.id,
    subjectId: q.subjectId,
    topic: q.topic,
    stem: q.stem,
    status: q.status,
    origin: q.origin,
    license: q.license,
    createdAt: q.createdAt.getTime(),
    timesAnswered: q.timesAnswered,
    timesCorrect: q.timesCorrect,
  };
}

export async function myQuestions(userId: string): Promise<MyQuestion[]> {
  const rows = await db.select().from(Q).where(eq(Q.authorId, userId)).orderBy(desc(Q.createdAt)).limit(200);
  return rows.map(toMine);
}

/** The author withdraws a question that is still waiting for review. */
export async function withdrawQuestion(userId: string, id: string) {
  const [row] = await db
    .delete(Q)
    .where(and(eq(Q.id, id), eq(Q.authorId, userId), eq(Q.status, "pending")))
    .returning({ id: Q.id });
  if (!row) throw new HttpError(404, "not_found");
}

/** Bank size per subject and origin (approved only) — shown on the "Savol qo‘shish" page. */
export async function bankStats() {
  const rows = await db
    .select({ subjectId: Q.subjectId, origin: Q.origin, n: sql<number>`count(*)::int` })
    .from(Q)
    .where(eq(Q.status, "approved"))
    .groupBy(Q.subjectId, Q.origin);
  return rows;
}
