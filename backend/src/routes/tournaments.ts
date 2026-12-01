// REST for tournaments — mounted at /api/tournaments. Service: src/tournaments/tournaments.ts; live engine: engine.ts.
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { authOptional, authRequired } from "../auth.js";
import { SUBJECTS } from "../db/questions-data.js";
import { broadcast, kick } from "../tournaments/engine.js";
import { dueLabel, notify, notifyTournament } from "../social/notifications.js";
import {
  cancelTournament,
  classStudentIds,
  createTournament,
  joinTournament,
  listTournaments,
  toInfos,
  tournamentDetail,
  TournamentError,
  withdrawTournament,
} from "../tournaments/tournaments.js";
import { wrap } from "./wrap.js";

export const tournamentsRouter = Router();

/** wrap() + TournamentError → `{ error, ...extra }` with its status. */
const handle = (fn: (req: Request, res: Response) => Promise<unknown>) =>
  wrap(async (req, res) => {
    try {
      await fn(req, res);
    } catch (e) {
      if (e instanceof TournamentError) return res.status(e.status).json({ error: e.code, ...e.extra });
      throw e;
    }
  });

const id = (req: Request) => String(req.params.id);

/** TournamentInfo[]: upcoming / live soonest first, finished newest first. `community` = a community's; `mine` = I'm registered. */
tournamentsRouter.get(
  "/",
  authOptional,
  handle(async (req, res) => {
    const q = z
      .object({
        status: z.enum(["upcoming", "live", "finished", "cancelled", "all"]).default("all"),
        community: z.string().max(60).optional(),
        mine: z.enum(["0", "1"]).optional(),
        class: z.string().max(40).optional(),
        limit: z.coerce.number().int().min(1).max(100).default(50),
      })
      .parse(req.query);
    res.json(await listTournaments(req.user?.id, { status: q.status, community: q.community, mine: q.mine === "1", classId: q.class, limit: q.limit }));
  }),
);

const Create = z
  .object({
    name: z.string().trim().min(3).max(80),
    description: z.string().max(500).optional(),
    format: z.enum(["arena", "swiss", "knockout"]),
    subjectId: z.string().refine((s) => SUBJECTS.some((x) => x.id === s), "unknown subject"),
    mode: z.enum(["bullet", "blitz", "rapid"]),
    rated: z.boolean().optional(),
    startsAt: z.number().int(),
    durationMin: z.number().int().min(10).max(180).optional(),
    rounds: z.number().int().min(3).max(9).optional(),
    minRating: z.number().int().min(0).max(4000).nullable().optional(),
    maxRating: z.number().int().min(0).max(4000).nullable().optional(),
    maxPlayers: z.number().int().min(2).max(500).nullable().optional(),
    communitySlug: z.string().max(60).optional(),
    classId: z.string().max(40).optional(),
    prize: z.string().max(200).optional(),
  })
  .strict();

/** → 201 TournamentInfo. Community tournaments: admins of that community only. */
tournamentsRouter.post(
  "/",
  authRequired,
  handle(async (req, res) => {
    const row = await createTournament(req.user!, Create.parse(req.body));
    kick(row.id);
    if (row.classId) void notifyClassTournament(row).catch((e) => console.error("class tournament notify", e));
    res.status(201).json((await toInfos([row], req.user!.id))[0]);
  }),
);

/** TournamentDetail: info + standings + games + knockout bracket. */
tournamentsRouter.get(
  "/:id",
  authOptional,
  handle(async (req, res) => res.json(await tournamentDetail(id(req), req.user?.id))),
);

/** Register / come back from an arena pause → TournamentInfo. 409 closed / full, 403 members_only / rating_low / rating_high. */
tournamentsRouter.post(
  "/:id/join",
  authRequired,
  handle(async (req, res) => {
    const t = await joinTournament(id(req), req.user!.id);
    broadcast(t.id);
    kick(t.id);
    res.json((await toInfos([t], req.user!.id))[0]);
  }),
);

/** Leave before the start / pause an arena / withdraw from swiss or knockout → TournamentInfo. */
tournamentsRouter.post(
  "/:id/withdraw",
  authRequired,
  handle(async (req, res) => {
    const t = await withdrawTournament(id(req), req.user!.id);
    broadcast(t.id);
    kick(t.id);
    res.json((await toInfos([t], req.user!.id))[0]);
  }),
);

/** Creator / community admin cancels an upcoming tournament (players are notified). */
tournamentsRouter.delete(
  "/:id",
  authRequired,
  handle(async (req, res) => {
    const { t, playerIds } = await cancelTournament(id(req), req.user!.id);
    for (const u of playerIds) await notifyTournament(u, t, { kind: "cancelled", why: "organizer" }).catch(() => {});
    broadcast(t.id);
    res.json({ ok: true });
  }),
);

/** Class tournament created: every student of the class gets a `tournament` notification (→ /t/:id). */
async function notifyClassTournament(t: { id: string; name: string; classId: string | null; organizer: string; startsAt: Date; createdBy: string | null }) {
  const when = dueLabel(t.startsAt);
  for (const userId of await classStudentIds(t.classId!)) {
    await notify({ userId, kind: "tournament", text: `«${t.organizer}» sinf turniri: «${t.name}», ${when} — qo‘shiling`, href: `/t/${t.id}`, actorId: t.createdBy ?? undefined });
  }
}
