// /api/questions — community question submissions (PRD §5.5). Moderation: routes/moderation.ts (/mod/questions).
import { Router } from "express";
import { z } from "zod";
import { authRequired } from "../auth.js";
import { rateLimit } from "../lib/rate-limit.js";
import { HttpError } from "../notebooks/notebooks.js";
import { bankStats, myQuestions, submitQuestion, withdrawQuestion } from "../questions/questions.js";
import { wrap } from "./wrap.js";

export const questionsRouter = Router();
const SUBJECTS = ["math", "physics", "uzlang", "history"] as const;

export const QuestionBody = z.object({
  subjectId: z.enum(SUBJECTS),
  topic: z.string().trim().min(2).max(60),
  stem: z.string().trim().min(10).max(600),
  options: z.array(z.string().trim().min(1).max(200)).length(4),
  correct: z.number().int().min(0).max(3),
  explanation: z.string().trim().min(10).max(1500),
  difficulty: z.enum(["easy", "medium", "hard"]),
  license: z.enum(["CC BY 4.0", "CC BY-SA 4.0", "Public domain", "Ilm-Mate"]),
  sourceName: z.string().trim().max(120).optional(),
  sourceUrl: z
    .string()
    .trim()
    .max(300)
    .regex(/^https?:\/\/[^\s]+$/i)
    .optional()
    .or(z.literal("").transform(() => undefined)),
});

const handle = (fn: Parameters<typeof wrap>[0]) =>
  wrap(async (req, res) => {
    try {
      await fn(req, res);
    } catch (e) {
      if (e instanceof HttpError) return res.status(e.status).json({ error: e.code, ...e.extra });
      throw e;
    }
  });

questionsRouter.get("/stats", handle(async (_req, res) => res.json(await bankStats())));

questionsRouter.get(
  "/mine",
  authRequired,
  handle(async (req, res) => res.json(await myQuestions(req.user!.id))),
);

questionsRouter.post(
  "/",
  authRequired,
  rateLimit(15, 60 * 60_000, "question.submit"),
  handle(async (req, res) => res.status(201).json(await submitQuestion(req.user!.id, QuestionBody.parse(req.body)))),
);

questionsRouter.delete(
  "/:id",
  authRequired,
  handle(async (req, res) => {
    await withdrawQuestion(req.user!.id, String(req.params.id));
    res.json({ ok: true });
  }),
);
