// /api/questions — community question submissions (PRD §5.5). Moderation: routes/moderation.ts (/mod/questions).
import { Router } from "express";
import { z } from "zod";
import { authRequired } from "../auth.js";
import { rateLimit } from "../lib/rate-limit.js";
import { HttpError } from "../notebooks/notebooks.js";
import { bankStats, myQuestions, submitQuestion, withdrawQuestion } from "../questions/questions.js";
import { aiEnabled, generateQuiz } from "../ai/openai.js";
import { SUBJECT_NAMES } from "../lib/subjects.js";
import type { QuestionDraftResponse } from "../contract/events.js";
import { wrap } from "./wrap.js";

export const questionsRouter = Router();
import { SUBJECTS } from "../lib/subjects.js";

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
  aiAssisted: z.boolean().optional(),
});

const DraftBody = z.object({
  subjectId: z.enum(SUBJECTS),
  topic: z.string().trim().max(60).optional(),
  difficulty: z.enum(["easy", "medium", "hard"]).optional(),
  count: z.number().int().min(1).max(10),
  sourceText: z.string().max(20_000).optional(),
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

/** AI drafts for the "Savol qo‘shish" form: nothing is stored; the user edits and sends them with POST /questions. */
questionsRouter.post(
  "/ai-draft",
  authRequired,
  rateLimit(10, 60 * 60_000, "question.ai-draft"),
  handle(async (req, res) => {
    const body = DraftBody.parse(req.body);
    if (!aiEnabled()) throw new HttpError(503, "ai_disabled");
    const subject = SUBJECT_NAMES[body.subjectId] ?? body.subjectId;
    let generated;
    try {
      generated = await generateQuiz(body.sourceText ?? "", body.count, subject, body.difficulty, { topic: body.topic, freeform: true });
    } catch (e) {
      console.warn("ai-draft failed:", (e as Error).message);
      throw new HttpError(502, "ai_failed");
    }
    if (!generated.length) throw new HttpError(502, "ai_failed");
    const out: QuestionDraftResponse = {
      drafts: generated.map((g) => ({ topic: (g.topic || body.topic || subject).slice(0, 60), stem: g.stem, options: g.options, correct: g.correct, explanation: g.explanation })),
    };
    res.json(out);
  }),
);

questionsRouter.delete(
  "/:id",
  authRequired,
  handle(async (req, res) => {
    await withdrawQuestion(req.user!.id, String(req.params.id));
    res.json({ ok: true });
  }),
);
