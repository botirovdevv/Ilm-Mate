// REST for teacher classes + assignments (PRD §8.8) — mounted on /api (paths /teacher/*, /classes/*, /assignments/*).
// Logic: src/teacher/teacher.ts. Every endpoint needs a JWT; HttpError → status + `{ error }`.
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { authRequired } from "../auth.js";
import * as T from "../teacher/teacher.js";
import { wrap } from "./wrap.js";
import { rateLimit } from "../lib/rate-limit.js";

import { SUBJECTS } from "../lib/subjects.js";
import * as CD from "../teacher/class-duels.js";
const MODES = ["bullet", "blitz", "rapid"] as const;

const handle = (fn: (req: Request, res: Response) => Promise<unknown>) =>
  wrap(async (req, res) => {
    try {
      await fn(req, res);
    } catch (e) {
      if (e instanceof T.HttpError) return res.status(e.status).json({ error: e.code, ...e.extra });
      throw e;
    }
  });

const me = (req: Request) => req.user!.id;
const p = (req: Request, k: string) => String(req.params[k]);

export const teacherRouter = Router();
teacherRouter.use(["/teacher", "/classes", "/assignments", "/class-matches"], authRequired);

// ---------- teacher role + question bank ----------
teacherRouter.post("/teacher/enable", handle(async (req, res) => res.json(await T.enableTeacher(me(req)))));

teacherRouter.get(
  "/teacher/questions",
  handle(async (req, res) => {
    const q = z.object({ subject: z.enum(SUBJECTS), topic: z.string().max(100).optional() }).parse(req.query);
    res.json(await T.bankQuestions(me(req), q.subject, q.topic || undefined));
  }),
);

// ---------- classes ----------
teacherRouter.get(
  "/classes",
  handle(async (req, res) => {
    const scope = req.query.role === "teacher" || req.query.role === "student" ? req.query.role : "all";
    res.json(await T.listClasses(me(req), scope));
  }),
);

teacherRouter.post(
  "/classes",
  handle(async (req, res) => {
    const body = z.object({ name: z.string().trim().min(2).max(60), subjectId: z.enum(SUBJECTS) }).parse(req.body);
    res.status(201).json(await T.createClass(me(req), body));
  }),
);

teacherRouter.post(
  "/classes/join",
  handle(async (req, res) => {
    const { code } = z.object({ code: z.string().trim().min(4).max(12) }).parse(req.body);
    res.json(await T.joinClass(me(req), code));
  }),
);

/** Open assignments across my classes (student view). */
teacherRouter.get("/assignments", handle(async (req, res) => res.json(await T.myAssignments(me(req)))));

teacherRouter.get("/classes/:id", handle(async (req, res) => res.json(await T.classInfo(p(req, "id"), me(req)))));

teacherRouter.patch(
  "/classes/:id",
  handle(async (req, res) => {
    const body = z.object({ name: z.string().trim().min(2).max(60).optional() }).parse(req.body);
    res.json(await T.updateClass(p(req, "id"), me(req), body));
  }),
);

teacherRouter.delete(
  "/classes/:id",
  handle(async (req, res) => {
    await T.deleteClass(p(req, "id"), me(req));
    res.json({ ok: true });
  }),
);

teacherRouter.post(
  "/classes/:id/leave",
  handle(async (req, res) => {
    await T.leaveClass(p(req, "id"), me(req));
    res.json({ ok: true });
  }),
);

teacherRouter.get("/classes/:id/students", handle(async (req, res) => res.json(await T.students(p(req, "id"), me(req)))));

teacherRouter.delete(
  "/classes/:id/students/:userId",
  handle(async (req, res) => {
    await T.removeStudent(p(req, "id"), me(req), p(req, "userId"));
    res.json({ ok: true });
  }),
);

teacherRouter.get("/classes/:id/analytics", handle(async (req, res) => res.json(await T.analytics(p(req, "id"), me(req)))));
teacherRouter.get("/classes/:id/leaderboard", handle(async (req, res) => res.json(await T.leaderboard(p(req, "id"), me(req)))));

teacherRouter.post(
  "/classes/:id/duel",
  handle(async (req, res) => {
    const body = z.object({ opponent: z.string().trim().min(1).max(64), mode: z.enum(MODES), rated: z.boolean().optional() }).parse(req.body);
    res.status(201).json(await T.classDuel(p(req, "id"), me(req), body));
  }),
);

// ---------- teacher-run class duels ----------
teacherRouter.get("/classes/:id/matches", handle(async (req, res) => res.json(await CD.listMatches(p(req, "id"), me(req)))));
teacherRouter.post(
  "/classes/:id/matches",
  rateLimit(30, 60_000, "class.matches"),
  handle(async (req, res) => {
    const pair = z.object({ a: z.string().trim().min(1).max(64), b: z.string().trim().min(1).max(64) });
    const body = z
      .object({ pairs: z.array(pair).min(1).max(30).optional(), auto: z.boolean().optional(), subjectId: z.enum(SUBJECTS).optional(), mode: z.enum(MODES), rated: z.boolean().optional() })
      .refine((b) => b.auto || b.pairs?.length, "pairs_or_auto")
      .parse(req.body);
    res.status(201).json(await CD.createMatches(p(req, "id"), me(req), body));
  }),
);
teacherRouter.delete(
  "/classes/:id/matches/:mid",
  handle(async (req, res) => {
    await CD.cancelMatch(p(req, "id"), p(req, "mid"), me(req));
    res.json({ ok: true });
  }),
);
teacherRouter.get("/class-matches/:mid", handle(async (req, res) => res.json(await CD.getMatch(p(req, "mid"), me(req)))));

// ---------- assignments ----------
teacherRouter.get("/classes/:id/assignments", handle(async (req, res) => res.json(await T.listAssignments(p(req, "id"), me(req)))));

const Create = z
  .object({
    title: z.string().trim().min(2).max(120),
    topic: z.string().trim().max(100).optional(),
    questionIds: z.array(z.string().min(1).max(64)).min(1).max(50).optional(),
    notebookQuizId: z.string().optional(),
    dueAt: z.number().int(),
    maxAttempts: z.number().int().min(1).max(10).optional(),
    timeLimitSec: z.number().int().min(60).max(10_800).nullable().optional(),
  })
  .refine((b) => !!b.questionIds !== !!b.notebookQuizId, { message: "exactly one of questionIds / notebookQuizId" });

teacherRouter.post(
  "/classes/:id/assignments",
  handle(async (req, res) => {
    res.status(201).json(await T.createAssignment(p(req, "id"), me(req), Create.parse(req.body)));
  }),
);

teacherRouter.get("/assignments/:id", handle(async (req, res) => res.json(await T.assignmentInfo(p(req, "id"), me(req)))));

teacherRouter.delete(
  "/assignments/:id",
  handle(async (req, res) => {
    await T.deleteAssignment(p(req, "id"), me(req));
    res.json({ ok: true });
  }),
);

teacherRouter.get("/assignments/:id/results", handle(async (req, res) => res.json(await T.assignmentResults(p(req, "id"), me(req)))));

teacherRouter.get(
  "/assignments/:id/attempts",
  handle(async (req, res) => {
    const of = typeof req.query.user === "string" && req.query.user ? req.query.user : undefined;
    res.json(await T.attemptResults(p(req, "id"), me(req), of));
  }),
);

teacherRouter.post("/assignments/:id/start", handle(async (req, res) => res.json(await T.startAttempt(p(req, "id"), me(req)))));
teacherRouter.post("/assignments/:id/next", handle(async (req, res) => res.json(await T.nextQuestion(p(req, "id"), me(req)))));

teacherRouter.post(
  "/assignments/:id/answer",
  handle(async (req, res) => {
    const body = z.object({ questionId: z.string().min(1).max(64), answer: z.array(z.string().max(64)).min(1).max(10) }).parse(req.body);
    res.json(await T.submitAnswer(p(req, "id"), me(req), body));
  }),
);

teacherRouter.post(
  "/assignments/:id/focus-lost",
  handle(async (req, res) => {
    await T.focusLost(p(req, "id"), me(req));
    res.json({ ok: true });
  }),
);
