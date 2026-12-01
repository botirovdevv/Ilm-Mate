// REST API. Response shapes mirror the frontend types (frontend/src/lib/realtime/duel-records.ts, lib/types/domain.ts).
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import { db, schema } from "../db/index.js";
import { authOptional, authRequired, signToken } from "../auth.js";
import { aiEnabled, explainAnswer, generateQuiz } from "../ai/openai.js";
import { toFull } from "../realtime/data.js";
import { challengeInfo, createChallenge, findChallenge, statusOf } from "../realtime/challenges.js";
import { PROVISIONAL_RD } from "../rating/glicko.js";

export const api = Router();
const SUBJECTS = ["math", "physics", "uzlang", "history"] as const;
const COLORS = ["#e3a540", "#9b6bf2", "#6aa6ff", "#f0645b", "#79c04a", "#2bb3a3", "#e0337f", "#c58af9"];

const wrap = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response) =>
  fn(req, res).catch((e) => {
    if (e instanceof z.ZodError) return res.status(400).json({ error: "invalid_input", issues: e.issues });
    console.error(e);
    res.status(500).json({ error: "internal" });
  });

api.get("/health", (_req, res) => res.json({ ok: true, ai: aiEnabled() }));

// ---------- Auth ----------
/** Dev/demo login: creates the user if needed. Replace with Telegram/phone/Google in production (PRD §2.2). */
api.post(
  "/auth/dev-login",
  wrap(async (req, res) => {
    const body = z.object({ username: z.string().regex(/^[a-z0-9_.]{3,20}$/i), name: z.string().min(1).max(60).optional(), region: z.string().optional() }).parse(req.body);
    const username = body.username.toLowerCase();
    let user = await db.query.users.findFirst({ where: eq(schema.users.username, username) });
    if (!user) {
      [user] = await db
        .insert(schema.users)
        .values({ username, name: body.name ?? username, region: body.region, avatarColor: COLORS[username.length % COLORS.length] })
        .returning();
    }
    if (user.role === "bot") return res.status(403).json({ error: "reserved" });
    res.json({ token: signToken({ id: user.id, username: user.username }), user });
  }),
);

// ---------- Users & ratings ----------
async function profile(userId: string) {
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
  return { ...user, ratings };
}

api.get(
  "/me",
  authRequired,
  wrap(async (req, res) => {
    const p = await profile(req.user!.id);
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
      .object({ subject: z.enum(SUBJECTS).default("math"), mode: z.enum(["bullet", "blitz", "rapid"]).default("blitz"), scope: z.enum(["all", "region", "friends"]).default("all"), region: z.string().optional(), limit: z.coerce.number().max(100).default(50) })
      .parse(req.query);
    const conds = [eq(schema.ratings.subjectId, q.subject), eq(schema.ratings.mode, q.mode), sql`${schema.ratings.rd} <= ${PROVISIONAL_RD}`, sql`${schema.users.role} <> 'bot'`];
    if (q.scope === "region" && q.region) conds.push(eq(schema.users.region, q.region));
    if (q.scope === "friends" && req.user) {
      const f = await friendIds(req.user.id);
      conds.push(inArray(schema.users.id, [req.user.id, ...f]));
    }
    const rows = await db
      .select({ id: schema.users.id, username: schema.users.username, name: schema.users.name, avatarColor: schema.users.avatarColor, region: schema.users.region, rating: schema.ratings.rating, games: schema.ratings.games })
      .from(schema.ratings)
      .innerJoin(schema.users, eq(schema.users.id, schema.ratings.userId))
      .where(and(...conds))
      .orderBy(desc(schema.ratings.rating))
      .limit(q.limit);
    res.json(rows.map((r, i) => ({ rank: i + 1, ...r, rating: Math.round(r.rating) })));
  }),
);

// ---------- Friends (PRD §5.2) ----------
async function friendIds(userId: string) {
  const rows = await db
    .select()
    .from(schema.friendships)
    .where(and(eq(schema.friendships.status, "accepted"), or(eq(schema.friendships.requesterId, userId), eq(schema.friendships.addresseeId, userId))));
  return rows.map((r) => (r.requesterId === userId ? r.addresseeId : r.requesterId));
}

api.get(
  "/friends",
  authRequired,
  wrap(async (req, res) => {
    const me = req.user!.id;
    const rows = await db.select().from(schema.friendships).where(or(eq(schema.friendships.requesterId, me), eq(schema.friendships.addresseeId, me)));
    const ids = rows.map((r) => (r.requesterId === me ? r.addresseeId : r.requesterId));
    const users = ids.length ? await db.select().from(schema.users).where(inArray(schema.users.id, ids)) : [];
    res.json(
      rows.map((r) => {
        const otherId = r.requesterId === me ? r.addresseeId : r.requesterId;
        const status = r.status === "pending" ? (r.requesterId === me ? "outgoing" : "incoming") : r.status;
        return { user: users.find((u) => u.id === otherId), status, since: r.createdAt };
      }),
    );
  }),
);

async function userIdByName(username: string) {
  return (await db.query.users.findFirst({ where: eq(schema.users.username, username.toLowerCase()) }))?.id;
}

api.post(
  "/friends/:username",
  authRequired,
  wrap(async (req, res) => {
    const other = await userIdByName(String(req.params.username));
    if (!other || other === req.user!.id) return res.status(404).json({ error: "not_found" });
    await db.insert(schema.friendships).values({ requesterId: req.user!.id, addresseeId: other }).onConflictDoNothing();
    res.json({ ok: true });
  }),
);

api.post(
  "/friends/:username/accept",
  authRequired,
  wrap(async (req, res) => {
    const other = await userIdByName(String(req.params.username));
    if (!other) return res.status(404).json({ error: "not_found" });
    await db
      .update(schema.friendships)
      .set({ status: "accepted" })
      .where(and(eq(schema.friendships.requesterId, other), eq(schema.friendships.addresseeId, req.user!.id)));
    res.json({ ok: true });
  }),
);

api.delete(
  "/friends/:username",
  authRequired,
  wrap(async (req, res) => {
    const other = await userIdByName(String(req.params.username));
    if (!other) return res.status(404).json({ error: "not_found" });
    const me = req.user!.id;
    await db
      .delete(schema.friendships)
      .where(or(and(eq(schema.friendships.requesterId, me), eq(schema.friendships.addresseeId, other)), and(eq(schema.friendships.requesterId, other), eq(schema.friendships.addresseeId, me))));
    res.json({ ok: true });
  }),
);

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
    const body = z.object({ targetType: z.enum(["question", "user", "room"]), targetId: z.string(), reason: z.string().min(2).max(200) }).parse(req.body);
    await db.insert(schema.reports).values({ ...body, reporterId: req.user!.id });
    // PRD §3.7: a question with 3 reports is pulled from duels pending moderation.
    if (body.targetType === "question") {
      await db.update(schema.questions).set({ reportCount: sql`${schema.questions.reportCount} + 1` }).where(eq(schema.questions.id, body.targetId));
    }
    res.json({ ok: true });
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
