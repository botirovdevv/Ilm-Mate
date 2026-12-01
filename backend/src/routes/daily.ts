// REST for daily (async) duels — mounted at /api/daily. Logic: src/daily/daily.ts. Types: DailyDuelInfo etc. in the contract.
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { authRequired } from "../auth.js";
import { createDaily, dailyInfo, DailyError, focusLost, listDaily, nextQuestion, remindDaily, resignDaily, settleIfOverdue, submitAnswer } from "../daily/daily.js";

const SUBJECTS = ["math", "physics", "uzlang", "history"] as const;

const wrap = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response) =>
  fn(req, res).catch((e) => {
    if (e instanceof z.ZodError) return res.status(400).json({ error: "invalid_input", issues: e.issues });
    if (e instanceof DailyError) return res.status(e.status).json({ error: e.code, ...e.extra });
    console.error(e);
    res.status(500).json({ error: "internal" });
  });

const duelId = (req: Request) => {
  const id = String(req.params.id);
  if (!z.string().uuid().safeParse(id).success) throw new DailyError(404, "not_found");
  return id;
};

/** `duelRecord` is the DuelRecord builder from routes/api.ts (same shape as GET /duels/:id). */
export function dailyRouter(duelRecord: (duelId: string, viewerId?: string) => Promise<unknown>) {
  const r = Router();
  r.use(authRequired);

  r.get(
    "/",
    wrap(async (req, res) => {
      const { status } = z.object({ status: z.enum(["active", "done"]).default("active") }).parse(req.query);
      res.json(await listDaily(req.user!.id, status));
    }),
  );

  r.post(
    "/",
    wrap(async (req, res) => {
      const body = z
        .object({ subjectId: z.enum(SUBJECTS), opponent: z.string().trim().min(1).max(40).optional(), rated: z.boolean().default(true) })
        .parse(req.body);
      res.status(201).json(await createDaily(req.user!.id, body));
    }),
  );

  r.get(
    "/:id",
    wrap(async (req, res) => {
      const id = duelId(req);
      await settleIfOverdue(id);
      const info = await dailyInfo(id, req.user!.id);
      if (!info) return res.status(404).json({ error: "not_found" });
      res.json(info);
    }),
  );

  r.post("/:id/next", wrap(async (req, res) => res.json(await nextQuestion(req.user!.id, duelId(req)))));

  r.post(
    "/:id/answer",
    wrap(async (req, res) => {
      const body = z.object({ questionId: z.string(), answer: z.array(z.string()).max(10), confident: z.boolean().default(false) }).parse(req.body);
      res.json(await submitAnswer(req.user!.id, duelId(req), body));
    }),
  );

  r.post(
    "/:id/focus-lost",
    wrap(async (req, res) => {
      await focusLost(req.user!.id, duelId(req));
      res.json({ ok: true });
    }),
  );

  r.post("/:id/resign", wrap(async (req, res) => res.json(await resignDaily(req.user!.id, duelId(req)))));

  /** Nudge the opponent (`daily_turn` notification). Once per DAILY_REMIND_HOURS per duel; 429 `too_soon` + `retryAt`. */
  r.post("/:id/remind", wrap(async (req, res) => res.json(await remindDaily(req.user!.id, duelId(req)))));

  /** The finished duel as a DuelRecord (Result / Review); 409 while it is still being played. */
  r.get(
    "/:id/result",
    wrap(async (req, res) => {
      const id = duelId(req);
      await settleIfOverdue(id);
      const info = await dailyInfo(id, req.user!.id);
      if (!info) return res.status(404).json({ error: "not_found" });
      if (info.status !== "finished") return res.status(409).json({ error: "not_finished", duel: info });
      res.json(await duelRecord(id, req.user!.id));
    }),
  );

  return r;
}
