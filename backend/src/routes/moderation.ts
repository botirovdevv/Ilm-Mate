// Moderation queue (/api/mod, moderator + admin) and admin panel (/api/admin, admin only). Service: src/moderation/.
import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { authRequired } from "../auth.js";
import { wrap } from "./wrap.js";
import {
  actOnFlag,
  actOnReports,
  adminStats,
  adminUsers,
  banUser,
  decideQuestion,
  decideRoom,
  listPendingRooms,
  listFlagged,
  listLog,
  listPending,
  listReports,
  ModError,
  requireRole,
  setRole,
  STAFF_ROLES,
  summary,
  unbanUser,
  userDetail,
  warnUser,
} from "../moderation/moderation.js";

export const moderationRouter = Router();

/** wrap() + ModError → `{ error, ...extra }` with its status. */
const handle = (fn: (req: Request, res: Response) => Promise<unknown>) =>
  wrap(async (req, res) => {
    try {
      await fn(req, res);
    } catch (e) {
      if (e instanceof ModError) return res.status(e.status).json({ error: e.code, ...e.extra });
      throw e;
    }
  });

const ADMIN = new Set(["admin"] as const);
/** authRequired + platform role check (403 `forbidden`). */
const staff = (roles: Set<string>) => [
  authRequired,
  (req: Request, res: Response, next: NextFunction) =>
    requireRole(req.user!.id, roles as never)
      .then(() => next())
      .catch((e) => (e instanceof ModError ? res.status(e.status).json({ error: e.code }) : res.status(500).json({ error: "internal" }))),
];
const mod = staff(STAFF_ROLES as Set<string>);
const admin = staff(ADMIN as Set<string>);

const Limit = (def: number, max: number) => z.coerce.number().int().min(1).max(max).default(def);
const Days = z.number().int().min(1).max(3650).nullable().optional();
const TargetType = z.enum(["question", "user", "room", "message", "room_message", "post", "comment"]);

moderationRouter.get("/mod/summary", ...mod, handle(async (_req, res) => res.json(await summary())));

moderationRouter.get(
  "/mod/reports",
  ...mod,
  handle(async (req, res) => {
    const q = z.object({ status: z.enum(["open", "all"]).default("open"), limit: Limit(100, 300) }).parse(req.query);
    res.json(await listReports(q));
  }),
);

moderationRouter.post(
  "/mod/reports/action",
  ...mod,
  handle(async (req, res) => {
    const p = z
      .object({
        targetType: TargetType,
        targetId: z.string().min(1).max(100),
        action: z.enum(["dismiss", "remove", "warn", "ban"]),
        days: Days,
        note: z.string().max(300).optional(),
        removeContent: z.boolean().optional(),
      })
      .parse(req.body);
    res.json(await actOnReports(req.user!.id, p));
  }),
);

moderationRouter.get(
  "/mod/duels",
  ...mod,
  handle(async (req, res) => res.json(await listFlagged(z.object({ limit: Limit(50, 200) }).parse(req.query).limit))),
);

moderationRouter.post(
  "/mod/duels/:duelId/:userId",
  ...mod,
  handle(async (req, res) => {
    const p = z.object({ action: z.enum(["dismiss", "warn", "ban"]), days: Days, note: z.string().max(300).optional() }).parse(req.body);
    const ids = z.object({ duelId: z.uuid(), userId: z.uuid() }).safeParse(req.params);
    if (!ids.success) return res.status(404).json({ error: "not_flagged" });
    await actOnFlag(req.user!.id, ids.data.duelId, ids.data.userId, p);
    res.json({ ok: true });
  }),
);

moderationRouter.get(
  "/mod/questions",
  ...mod,
  handle(async (req, res) => res.json(await listPending(z.object({ limit: Limit(100, 300) }).parse(req.query).limit))),
);

moderationRouter.post(
  "/mod/questions/:id",
  ...mod,
  handle(async (req, res) => {
    const p = z
      .object({
        action: z.enum(["approve", "reject"]),
        note: z.string().trim().max(300).optional(),
        edit: z
          .object({
            stem: z.string().trim().min(10).max(600),
            options: z.array(z.string().trim().min(1).max(200)).length(4),
            correct: z.number().int().min(0).max(3),
            explanation: z.string().trim().min(10).max(1500),
            topic: z.string().trim().min(2).max(60),
          })
          .partial()
          .optional(),
      })
      .parse(req.body);
    await decideQuestion(req.user!.id, String(req.params.id), p.action === "approve", { note: p.note, edit: p.edit });
    res.json({ ok: true });
  }),
);

moderationRouter.get(
  "/mod/rooms",
  ...mod,
  handle(async (req, res) => res.json(await listPendingRooms(z.object({ limit: Limit(100, 300) }).parse(req.query).limit))),
);

moderationRouter.post(
  "/mod/rooms/:code",
  ...mod,
  handle(async (req, res) => {
    const p = z.object({ action: z.enum(["approve", "reject"]) }).parse(req.body);
    await decideRoom(req.user!.id, String(req.params.code), p.action === "approve");
    res.json({ ok: true });
  }),
);

moderationRouter.get("/mod/users/:id", ...mod, handle(async (req, res) => res.json(await userDetail(String(req.params.id)))));

const uid = (req: Request) => {
  const r = z.uuid().safeParse(req.params.id);
  if (!r.success) throw new ModError(404, "user_not_found");
  return r.data;
};

moderationRouter.post(
  "/mod/users/:id/warn",
  ...mod,
  handle(async (req, res) => {
    const p = z.object({ reason: z.string().trim().min(2).max(300) }).parse(req.body);
    await warnUser(req.user!.id, uid(req), p.reason);
    res.json(await userDetail(uid(req)));
  }),
);

moderationRouter.post(
  "/mod/users/:id/ban",
  ...mod,
  handle(async (req, res) => {
    const p = z.object({ days: Days, reason: z.string().trim().min(2).max(300) }).parse(req.body);
    await banUser(req.user!.id, uid(req), p.days ?? null, p.reason);
    res.json(await userDetail(uid(req)));
  }),
);

moderationRouter.delete(
  "/mod/users/:id/ban",
  ...mod,
  handle(async (req, res) => {
    await unbanUser(req.user!.id, uid(req));
    res.json(await userDetail(uid(req)));
  }),
);

moderationRouter.get(
  "/mod/log",
  ...mod,
  handle(async (req, res) => {
    const q = z.object({ limit: Limit(100, 500), user: z.uuid().optional() }).parse(req.query);
    res.json(await listLog({ limit: q.limit, userId: q.user }));
  }),
);

// ---------------------------------------------------------------- admin

moderationRouter.get("/admin/stats", ...admin, handle(async (_req, res) => res.json(await adminStats())));

moderationRouter.get(
  "/admin/users",
  ...admin,
  handle(async (req, res) => {
    const q = z.object({ q: z.string().max(60).optional(), limit: Limit(50, 200) }).parse(req.query);
    res.json(await adminUsers(q.q, q.limit));
  }),
);

moderationRouter.post(
  "/admin/users/:id/role",
  ...admin,
  handle(async (req, res) => {
    const p = z.object({ role: z.enum(["student", "teacher", "moderator", "admin"]) }).parse(req.body);
    res.json(await setRole(req.user!.id, uid(req), p.role));
  }),
);
