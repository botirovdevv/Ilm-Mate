// DB helpers used by the duel engine.
import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import { db, schema } from "../db/index.js";
import type { DuelMode, PlayerSummary, PublicQuestion, Question } from "../contract/domain.js";

export type DbQuestion = typeof schema.questions.$inferSelect;

export async function getUser(id: string) {
  return db.query.users.findFirst({ where: eq(schema.users.id, id) });
}

/** Rating row for (user, subject, mode), created with defaults if missing. */
export type DbRating = typeof schema.ratings.$inferSelect;

export async function getRating(userId: string, subjectId: string, mode: string): Promise<DbRating> {
  const found = await db.query.ratings.findFirst({
    where: and(eq(schema.ratings.userId, userId), eq(schema.ratings.subjectId, subjectId), eq(schema.ratings.mode, mode)),
  });
  if (found) return found;
  const [row] = await db.insert(schema.ratings).values({ userId, subjectId, mode }).onConflictDoNothing().returning();
  return row ?? (await getRating(userId, subjectId, mode));
}

export async function playerSummary(userId: string, subjectId: string, mode: DuelMode): Promise<PlayerSummary> {
  const [u, r] = await Promise.all([getUser(userId), getRating(userId, subjectId, mode)]);
  if (!u) throw new Error(`user ${userId} not found`);
  return {
    id: u.id,
    username: u.username,
    name: u.name.split(" ")[0],
    avatarColor: u.avatarColor,
    rating: Math.round(r.rating),
    rd: Math.round(r.rd),
    region: u.region ?? undefined,
    isBot: u.role === "bot",
  };
}

/**
 * PRD §4.5: questions near the players' average rating, ordered easy → hard,
 * excluding ones either player saw in the last 30 days, max 3 per topic.
 */
export async function pickQuestions(subjectId: string, avgRating: number, count: number, userIds: string[]): Promise<DbQuestion[]> {
  const seen = await db
    .selectDistinct({ id: schema.duelAnswers.questionId })
    .from(schema.duelAnswers)
    .innerJoin(schema.duels, eq(schema.duels.id, schema.duelAnswers.duelId))
    .where(and(inArray(schema.duelAnswers.userId, userIds), sql`${schema.duels.startedAt} > now() - interval '30 days'`));
  const seenIds = new Set(seen.map((s) => s.id));

  const pool = await db
    .select()
    .from(schema.questions)
    .where(and(eq(schema.questions.subjectId, subjectId), eq(schema.questions.status, "approved"), ne(schema.questions.origin, "ai"), sql`${schema.questions.reportCount} < 3`))
    .orderBy(asc(sql`abs(${schema.questions.difficultyRating} - ${avgRating})`));

  // Prefer unseen questions; fall back to seen ones when the bank is small (hackathon seed).
  const ordered = [...pool.filter((q) => !seenIds.has(q.id)), ...pool.filter((q) => seenIds.has(q.id))];
  const perTopic = new Map<string, number>();
  const picked: DbQuestion[] = [];
  for (const q of ordered) {
    if (picked.length >= count) break;
    const n = perTopic.get(q.topic) ?? 0;
    if (n >= 3) continue;
    perTopic.set(q.topic, n + 1);
    picked.push(q);
  }
  for (const q of ordered) if (picked.length < count && !picked.includes(q)) picked.push(q);
  return picked.sort((a, b) => a.difficultyRating - b.difficultyRating);
}

export function toPublic(q: DbQuestion): PublicQuestion {
  return {
    id: q.id,
    type: q.type as PublicQuestion["type"],
    stem: q.stem,
    options: q.options,
    topic: q.topic,
    difficultyLabel: q.difficultyLabel as PublicQuestion["difficultyLabel"],
  };
}

export function toFull(q: DbQuestion): Question {
  return {
    ...toPublic(q),
    correctAnswer: q.correctAnswer,
    explanation: q.explanation,
    distractorNotes: q.distractorNotes ?? undefined,
    difficultyRating: q.difficultyRating,
    avgTimeSec: q.avgTimeSec,
    source: { origin: q.origin, license: q.license, ...(q.sourceName ? { sourceName: q.sourceName } : {}), ...(q.sourceUrl ? { sourceUrl: q.sourceUrl } : {}) },
  };
}

/** A bot account whose rating is set close to the human (PRD §4.1.6). */
export async function pickBot(subjectId: string, mode: DuelMode, nearRating: number) {
  const bots = await db.query.users.findMany({ where: eq(schema.users.role, "bot") });
  if (!bots.length) throw new Error("no bot users — run `pnpm db:seed`");
  const bot = bots[Math.floor(Math.random() * bots.length)];
  const rating = Math.round(nearRating + (Math.random() * 120 - 60));
  await db
    .insert(schema.ratings)
    .values({ userId: bot.id, subjectId, mode, rating, rd: 80, peak: rating })
    .onConflictDoUpdate({ target: [schema.ratings.userId, schema.ratings.subjectId, schema.ratings.mode], set: { rating } });
  return bot;
}
