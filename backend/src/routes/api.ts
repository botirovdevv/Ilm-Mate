// REST API. Response shapes mirror the frontend types (frontend/src/lib/realtime/duel-records.ts, lib/types/domain.ts).
import { Router } from "express";
import { z } from "zod";
import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import { db, schema } from "../db/index.js";
import { authOptional, authRequired } from "../auth.js";
import { auth } from "./auth.js";
import { friendIds, social } from "./social.js";
import { wrap } from "./wrap.js";
import { publicUser, selfUser } from "../login/accounts.js";
import { emailLoginOf } from "../login/email-auth.js";
import { aiEnabled, explainAnswer, generateQuiz } from "../ai/openai.js";
import { toFull } from "../realtime/data.js";
import { challengeInfo, createChallenge, findChallenge, statusOf } from "../realtime/challenges.js";
import { PROVISIONAL_RD } from "../rating/glicko.js";
import { dailyRouter } from "./daily.js";
import { leagues } from "./leagues.js";
import { notebooksRouter } from "./notebooks.js";
import { communitiesRouter } from "./communities.js";
import { livekitWebhook, roomsRouter } from "./rooms.js";
import { teacherRouter } from "./teacher.js";
import { tournamentsRouter } from "./tournaments.js";
import { tierName, weeklyXp } from "../leagues/leagues.js";
import { weekOf } from "../leagues/week.js";
import { createReport, ModError } from "../moderation/moderation.js";
import { moderationRouter } from "./moderation.js";
import { badgesOf } from "../badges/badges.js";

export const api = Router();
const SUBJECTS = ["math", "physics", "uzlang", "history"] as const;


api.get("/health", (_req, res) => res.json({ ok: true, ai: aiEnabled() }));

// ---------- Auth ----------
// dev-login, Telegram, Google, phone OTP, username onboarding: see routes/auth.ts (PRD §2.2).
api.use("/auth", auth);

// ---------- Users & ratings ----------
async function profile(userId: string, self = false) {
  const user = await db.query.users.findFirst({ where: eq(schema.users.id, userId) });
  if (!user) return null;
  const rows = await db.select().from(schema.ratings).where(eq(schema.ratings.userId, userId));
  const history = await db
    .select({ subjectId: schema.ratingHistory.subjectId, mode: schema.ratingHistory.mode, rating: schema.ratingHistory.rating })
    .from(schema.ratingHistory)
    .where(eq(schema.ratingHistory.userId, userId))
    .orderBy(asc(schema.ratingHistory.createdAt));
  const ratings = rows.map((r) => ({
    subjectId: r.subjectId,
    mode: r.mode,
    rating: Math.round(r.rating),
    rd: Math.round(r.rd),
    provisional: r.rd > PROVISIONAL_RD,
    games: r.games,
    wins: r.wins,
    losses: r.losses,
    draws: r.draws,
    peak: Math.round(r.peak),
    history: history.filter((h) => h.subjectId === r.subjectId && h.mode === r.mode).slice(-30).map((h) => Math.round(h.rating)),
  }));
  return { ...(self ? selfUser(user, await emailLoginOf(userId)) : publicUser(user)), weeklyXp: await weeklyXp(userId), leagueName: tierName(user.leagueTier), badges: await badgesOf(userId), ratings };
}

api.get(
  "/me",
  authRequired,
  wrap(async (req, res) => {
    const p = await profile(req.user!.id, true);
    if (!p) return res.status(404).json({ error: "not_found" });
    res.json(p);
  }),
);

api.get(
  "/users/:username",
  wrap(async (req, res) => {
    const u = await db.query.users.findFirst({ where: eq(schema.users.username, String(req.params.username).toLowerCase()) });
    if (!u) return res.status(404).json({ error: "not_found" });
    res.json(await profile(u.id));
  }),
);

// ---------- Duels ----------
/** Full duel record from the viewer's perspective — the shape the Review/Result screens use (DuelRecord). */
async function duelRecord(duelId: string, viewerId?: string) {
  const duel = await db.query.duels.findFirst({ where: eq(schema.duels.id, duelId) });
  if (!duel || duel.status !== "finished") return null;
  const players = await db.select().from(schema.duelPlayers).where(eq(schema.duelPlayers.duelId, duelId)).orderBy(asc(schema.duelPlayers.seat));
  if (players.length !== 2) return null;
  const meRow = players.find((p) => p.userId === viewerId) ?? players[0];
  const oppRow = players.find((p) => p !== meRow)!;
  const users = await db.select().from(schema.users).where(inArray(schema.users.id, [meRow.userId, oppRow.userId]));
  const qRows = await db
    .select({ order: schema.duelQuestions.order, q: schema.questions })
    .from(schema.duelQuestions)
    .innerJoin(schema.questions, eq(schema.questions.id, schema.duelQuestions.questionId))
    .where(eq(schema.duelQuestions.duelId, duelId))
    .orderBy(asc(schema.duelQuestions.order));
  const answers = await db.select().from(schema.duelAnswers).where(eq(schema.duelAnswers.duelId, duelId));
  const summary = (row: typeof meRow) => {
    const u = users.find((x) => x.id === row.userId)!;
    return { id: u.id, username: u.username, name: u.name.split(" ")[0], avatarColor: u.avatarColor, rating: Math.round(row.ratingBefore), rd: 0, region: u.region ?? undefined, isBot: u.role === "bot" };
  };
  const result = (userId: string, questionId: string, windowMs: number) => {
    const a = answers.find((x) => x.userId === userId && x.questionId === questionId);
    return a ? { answer: a.answer, isCorrect: a.isCorrect, timeMs: a.timeMs, confident: a.confident, points: a.points } : { answer: null, isCorrect: false, timeMs: windowMs, confident: false, points: 0 };
  };
  const windowMs = ({ bullet: 30, blitz: 60, rapid: 90, daily: 90 } as Record<string, number>)[duel.mode] * 1000;
  return {
    duelId: duel.id,
    mode: duel.mode,
    subjectId: duel.subjectId,
    rated: duel.rated,
    me: summary(meRow),
    opponent: summary(oppRow),
    questions: qRows.map(({ q }) => ({ question: toFull(q), me: result(meRow.userId, q.id, windowMs), opponent: result(oppRow.userId, q.id, windowMs) })),
    end: {
      duelId: duel.id,
      outcome: meRow.outcome,
      reason: duel.reason ?? "completed",
      score: { me: meRow.score, opponent: oppRow.score },
      totalTimeMs: { me: meRow.totalTimeMs, opponent: oppRow.totalTimeMs },
      rating: { before: Math.round(meRow.ratingBefore), after: Math.round(meRow.ratingAfter ?? meRow.ratingBefore), delta: Math.round(meRow.ratingAfter ?? meRow.ratingBefore) - Math.round(meRow.ratingBefore) },
      xp: meRow.xp,
      integrity: {
        me: { suspicious: meRow.suspicious, reasons: meRow.suspicionReasons },
        opponent: { suspicious: oppRow.suspicious, reasons: oppRow.suspicionReasons },
      },
    },
    finishedAt: duel.endedAt?.getTime() ?? duel.startedAt.getTime(),
  };
}

api.get(
  "/duels/:id",
  authOptional,
  wrap(async (req, res) => {
    const id = String(req.params.id);
    if (!z.string().uuid().safeParse(id).success) return res.status(404).json({ error: "not_found" });
    const rec = await duelRecord(id, req.user?.id);
    if (!rec) return res.status(404).json({ error: "not_found" });
    res.json(rec);
  }),
);

/** Recent finished duels of a user (newest first), compact rows for lists. */
api.get(
  "/users/:username/duels",
  wrap(async (req, res) => {
    const u = await db.query.users.findFirst({ where: eq(schema.users.username, String(req.params.username).toLowerCase()) });
    if (!u) return res.status(404).json({ error: "not_found" });
    const limit = Math.min(50, Number(req.query.limit ?? 20));
    const mine = await db
      .select({ duelId: schema.duelPlayers.duelId })
      .from(schema.duelPlayers)
      .innerJoin(schema.duels, eq(schema.duels.id, schema.duelPlayers.duelId))
      .where(and(eq(schema.duelPlayers.userId, u.id), eq(schema.duels.status, "finished")))
      .orderBy(desc(schema.duels.endedAt))
      .limit(limit);
    const records = await Promise.all(mine.map((m) => duelRecord(m.duelId, u.id)));
    res.json(records.filter(Boolean));
  }),
);

// ---------- Leaderboard (PRD §8.6) ----------
api.get(
  "/leaderboard",
  authOptional,
  wrap(async (req, res) => {
    const q = z
      .object({ subject: z.enum(SUBJECTS).default("math"), mode: z.enum(["bullet", "blitz", "rapid", "daily"]).default("blitz"), scope: z.enum(["all", "region", "friends", "weekly"]).default("all"), region: z.string().optional(), limit: z.coerce.number().max(100).default(50) })
      .parse(req.query);
    const conds = [eq(schema.ratings.subjectId, q.subject), eq(schema.ratings.mode, q.mode), sql`${schema.ratings.rd} <= ${PROVISIONAL_RD}`, sql`${schema.users.role} <> 'bot'`];
    if (q.scope === "region" && q.region) conds.push(eq(schema.users.region, q.region));
    if (q.scope === "friends" && req.user) {
      const f = await friendIds(req.user.id);
      conds.push(inArray(schema.users.id, [req.user.id, ...f]));
    }
    // Weekly growth = rating now − rating before the first rated game of this league week (Tashkent Monday).
    // Only players with a rated game this week are listed (scope "weekly"); other scopes report it too.
    const weekStart = weekOf(new Date()).start.toISOString();
    const startRating = sql<number | null>`(
      select dp.rating_before from ${schema.ratingHistory} h
      join ${schema.duelPlayers} dp on dp.duel_id = h.duel_id and dp.user_id = h.user_id
      where h.user_id = ${schema.ratings.userId} and h.subject_id = ${schema.ratings.subjectId} and h.mode = ${schema.ratings.mode}
        and h.created_at >= ${weekStart}::timestamptz
      order by h.created_at asc limit 1)`;
    const growth = sql<number>`coalesce(${schema.ratings.rating} - ${startRating}, 0)`;
    if (q.scope === "weekly") conds.push(sql`${startRating} is not null`);
    const rows = await db
      .select({ id: schema.users.id, username: schema.users.username, name: schema.users.name, avatarColor: schema.users.avatarColor, region: schema.users.region, rating: schema.ratings.rating, games: schema.ratings.games, growth })
      .from(schema.ratings)
      .innerJoin(schema.users, eq(schema.users.id, schema.ratings.userId))
      .where(and(...conds))
      .orderBy(q.scope === "weekly" ? desc(growth) : desc(schema.ratings.rating), desc(schema.ratings.rating))
      .limit(q.limit);
    res.json(rows.map((r, i) => ({ rank: i + 1, ...r, rating: Math.round(r.rating), growth: Math.round(Number(r.growth)) })));
  }),
);

// ---------- Friends, direct messages, notifications (PRD §5.2–5.5): routes/social.ts ----------
api.use(social);

// ---------- Review comments & reports ----------
api.get(
  "/duels/:id/comments",
  wrap(async (req, res) => {
    const rows = await db
      .select({ id: schema.reviewComments.id, questionId: schema.reviewComments.questionId, text: schema.reviewComments.text, createdAt: schema.reviewComments.createdAt, username: schema.users.username })
      .from(schema.reviewComments)
      .innerJoin(schema.users, eq(schema.users.id, schema.reviewComments.userId))
      .where(eq(schema.reviewComments.duelId, String(req.params.id)))
      .orderBy(asc(schema.reviewComments.createdAt));
    res.json(rows);
  }),
);

api.post(
  "/duels/:id/comments",
  authRequired,
  wrap(async (req, res) => {
    const body = z.object({ questionId: z.string(), text: z.string().min(1).max(1000) }).parse(req.body);
    const [row] = await db.insert(schema.reviewComments).values({ duelId: String(req.params.id), questionId: body.questionId, userId: req.user!.id, text: body.text }).returning();
    res.json(row);
  }),
);

api.post(
  "/reports",
  authRequired,
  wrap(async (req, res) => {
    const body = z
      .object({
        targetType: z.enum(["question", "user", "room", "message", "post", "comment"]),
        targetId: z.string().min(1).max(100),
        reason: z.string().trim().min(2).max(200),
        context: z.literal("chat").optional(),
      })
      .parse(req.body);
    // PRD §3.7: a question with 3 reports is pulled from duels pending moderation (src/moderation/moderation.ts).
    try {
      const r = await createReport(req.user!.id, body);
      res.json({ ok: true, ...r });
    } catch (e) {
      if (e instanceof ModError) return res.status(e.status).json({ error: e.code, ...e.extra });
      throw e;
    }
  }),
);

// ---------- AI ----------
api.post(
  "/ai/explain",
  authOptional,
  wrap(async (req, res) => {
    const body = z.object({ questionId: z.string(), picked: z.string().nullable() }).parse(req.body);
    const q = await db.query.questions.findFirst({ where: eq(schema.questions.id, body.questionId) });
    if (!q) return res.status(404).json({ error: "not_found" });
    res.json(await explainAnswer(toFull(q), body.picked));
  }),
);

/** Notebook test generation. With AI: from source text; without: picks bank questions of the subject. */
api.post(
  "/ai/quiz",
  authOptional,
  wrap(async (req, res) => {
    const body = z.object({ subjectId: z.enum(SUBJECTS), count: z.number().int().min(3).max(20).default(10), sourceText: z.string().max(50000).optional() }).parse(req.body);
    const generated = await generateQuiz(body.sourceText ?? "", body.count, body.subjectId);
    if (generated.length) return res.json({ source: "ai", questions: generated });
    const bank = await db
      .select()
      .from(schema.questions)
      .where(and(eq(schema.questions.subjectId, body.subjectId), eq(schema.questions.status, "approved")))
      .orderBy(sql`random()`)
      .limit(body.count);
    res.json({ source: "bank", questions: bank.map(toFull) });
  }),
);

// ---------- Friend challenge via link /d/:code (PRD §4.1.3) ----------
api.post(
  "/challenges",
  authRequired,
  wrap(async (req, res) => {
    const body = z.object({ subjectId: z.enum(SUBJECTS), mode: z.enum(["bullet", "blitz", "rapid"]), rated: z.boolean().default(false) }).parse(req.body);
    const row = await createChallenge(req.user!.id, body.subjectId, body.mode, body.rated);
    res.status(201).json(await challengeInfo(row, req.user!.id));
  }),
);

api.get(
  "/challenges/:code",
  authOptional,
  wrap(async (req, res) => {
    const row = await findChallenge(String(req.params.code));
    if (!row) return res.status(404).json({ error: "not_found" });
    res.json(await challengeInfo(row, req.user?.id));
  }),
);

api.delete(
  "/challenges/:code",
  authRequired,
  wrap(async (req, res) => {
    const row = await findChallenge(String(req.params.code));
    if (!row) return res.status(404).json({ error: "not_found" });
    if (row.creatorId !== req.user!.id) return res.status(403).json({ error: "forbidden" });
    if (statusOf(row) === "open") await db.update(schema.challenges).set({ status: "cancelled" }).where(eq(schema.challenges.code, row.code));
    res.json({ ok: true });
  }),
);

// ---------- Daily (async) duels — see routes/daily.ts, src/daily/daily.ts ----------
api.use("/daily", dailyRouter(duelRecord));

// ---------- Weekly XP leagues (PRD §8.3): routes/leagues.ts ----------
api.use("/leagues", leagues);

// ---------- AI Notebook (PRD §6.7): routes/notebooks.ts ----------
api.use("/notebooks", notebooksRouter);

// ---------- Communities (PRD §5.6): routes/communities.ts ----------
api.use("/communities", communitiesRouter);
// ---------- Study rooms + LiveKit webhook (PRD §7): routes/rooms.ts ----------
api.use("/rooms", roomsRouter);
api.use("/livekit/webhook", livekitWebhook);

// ---------- Teacher classes + assignments (PRD §8.8): routes/teacher.ts (/teacher, /classes, /assignments) ----------
api.use(teacherRouter);
// ---------- Tournaments (arena / swiss / knockout): routes/tournaments.ts, src/tournaments/ ----------
api.use("/tournaments", tournamentsRouter);
// ---------- Moderation queue (/mod, moderator + admin) and admin panel (/admin): routes/moderation.ts, src/moderation/ ----------
api.use(moderationRouter);
