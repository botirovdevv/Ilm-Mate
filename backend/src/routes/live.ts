// /api/live — Live Quiz sessions (Kahoot-style). Realtime events: src/realtime/socket.ts (`lq.*`).
import { Router } from "express";
import { z } from "zod";
import { authRequired } from "../auth.js";
import { rateLimit } from "../lib/rate-limit.js";
import { HttpError } from "../notebooks/notebooks.js";
import { createSession, getSession, history, joinSession, leaveSession, mySessions, stateFor } from "../livequiz/livequiz.js";
import { wrap } from "./wrap.js";

export const liveRouter = Router();
const SUBJECTS = ["math", "physics", "uzlang", "history"] as const;

const handle = (fn: Parameters<typeof wrap>[0]) =>
  wrap(async (req, res) => {
    try {
      await fn(req, res);
    } catch (e) {
      if (e instanceof HttpError) return res.status(e.status).json({ error: e.code, ...e.extra });
      throw e;
    }
  });

const pinOf = (v: unknown) => {
  const pin = String(v ?? "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(pin)) throw new HttpError(404, "not_found");
  return pin;
};

liveRouter.post(
  "/",
  authRequired,
  rateLimit(20, 60 * 60_000, "live.create"),
  handle(async (req, res) => {
    const p = z
      .object({
        subjectId: z.enum(SUBJECTS),
        count: z.number().int().min(5).max(20),
        timeSec: z.union([z.literal(10), z.literal(20), z.literal(30)]),
        topic: z.string().trim().min(1).max(60).optional(),
        title: z.string().trim().min(1).max(60).optional(),
      })
      .parse(req.body);
    res.status(201).json(await createSession(req.user!.id, p));
  }),
);

liveRouter.get("/mine", authRequired, handle(async (req, res) => res.json(mySessions(req.user!.id))));
liveRouter.get("/history", authRequired, handle(async (req, res) => res.json(await history(req.user!.id))));

liveRouter.get(
  "/:pin",
  authRequired,
  rateLimit(120, 60_000, "live.get"),
  handle(async (req, res) => {
    const s = getSession(pinOf(req.params.pin));
    if (!s) return res.status(404).json({ error: "not_found" });
    res.json(stateFor(s, req.user!.id));
  }),
);

liveRouter.post(
  "/:pin/join",
  authRequired,
  // PIN guessing: 30 tries a minute per user.
  rateLimit(30, 60_000, "live.join"),
  handle(async (req, res) => {
    const { nickname } = z.object({ nickname: z.string().max(40).default("") }).parse(req.body ?? {});
    res.json(await joinSession(pinOf(req.params.pin), req.user!.id, nickname));
  }),
);

liveRouter.post(
  "/:pin/leave",
  authRequired,
  handle(async (req, res) => {
    leaveSession(pinOf(req.params.pin), req.user!.id);
    res.json({ ok: true });
  }),
);
