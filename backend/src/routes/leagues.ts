// REST for weekly XP leagues (PRD §8.3) — mounted at /api/leagues. Logic: src/leagues/leagues.ts.
import { Router } from "express";
import { z } from "zod";
import { authRequired } from "../auth.js";
import { leagueHistory, leagueStanding } from "../leagues/leagues.js";
import { wrap } from "./wrap.js";

export const leagues = Router();
leagues.use(authRequired);

/** LeagueStanding: my tier, my group table (with promote / demote zones), my rank, XP, today's XP vs cap. */
leagues.get("/me", wrap(async (req, res) => res.json(await leagueStanding(req.user!.id))));

/** LeagueHistoryItem[]: my finished weeks, newest first. */
leagues.get(
  "/history",
  wrap(async (req, res) => {
    const { limit } = z.object({ limit: z.coerce.number().int().min(1).max(52).default(20) }).parse(req.query);
    res.json(await leagueHistory(req.user!.id, limit));
  }),
);
