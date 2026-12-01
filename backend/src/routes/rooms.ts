// REST for study rooms (PRD §7) — mounted at /api/rooms; LiveKit webhook at /api/livekit/webhook.
// Logic: src/rooms/rooms.ts, tokens: src/rooms/livekit.ts. `:code` accepts the 6-char code or the room uuid.
import express, { Router, type Request, type Response } from "express";
import { z } from "zod";
import { authRequired } from "../auth.js";
import { config } from "../config.js";
import { HttpError } from "../notebooks/notebooks.js";
import { livekitEnabled, webhookReceiver } from "../rooms/livekit.js";
import {
  closeRoom,
  createRoom,
  findRoom,
  joinRoom,
  leaveRoom,
  listRooms,
  messages,
  moderate,
  onLivekitEvent,
  roomInfo,
  sendMessage,
  tokenFor,
  updateRoom,
} from "../rooms/rooms.js";
import { wrap } from "./wrap.js";

const SUBJECTS = ["math", "physics", "uzlang", "history"] as const;
const TYPES = ["focus", "lesson", "quiz", "coop", "free"] as const;

/** wrap() + HttpError → status + `{ error, ...extra }`. */
const handle = (fn: (req: Request, res: Response) => Promise<unknown>) =>
  wrap(async (req, res) => {
    try {
      await fn(req, res);
    } catch (e) {
      if (e instanceof HttpError) return res.status(e.status).json({ error: e.code, ...e.extra });
      throw e;
    }
  });

const me = (req: Request) => req.user!.id;
const room = (req: Request) => findRoom(String(req.params.code));

export const roomsRouter = Router();
roomsRouter.use(authRequired);

/** GET /rooms/config → RoomsConfig */
roomsRouter.get("/config", (_req, res) => res.json({ livekit: livekitEnabled(), url: livekitEnabled() ? config.LIVEKIT_URL : null }));

/** GET /rooms?scope=all|mine → RoomInfo[] (public open rooms + mine; busiest first). */
roomsRouter.get(
  "/",
  handle(async (req, res) => {
    const scope = req.query.scope === "mine" ? "mine" : "all";
    res.json(await listRooms(me(req), scope));
  }),
);

const Create = z.object({
  name: z.string().trim().min(3).max(60),
  type: z.enum(TYPES).default("focus"),
  subjectId: z.enum(SUBJECTS),
  topic: z.string().trim().max(120).nullish(),
  visibility: z.enum(["public", "private"]).default("public"),
  capacity: z.coerce.number().int().min(2).max(50).default(10),
  scheduledAt: z.number().int().positive().nullish(),
});

/** POST /rooms → 201 RoomInfo (I am the host and already in the room). */
roomsRouter.post(
  "/",
  handle(async (req, res) => {
    const p = Create.parse(req.body);
    if (p.scheduledAt && p.scheduledAt > Date.now() + 30 * 86400_000) throw new HttpError(400, "invalid_input", { field: "scheduledAt" });
    const r = await createRoom(me(req), p);
    res.status(201).json(await roomInfo(r, me(req)));
  }),
);

/** GET /rooms/:code → RoomInfo (anyone with the code). */
roomsRouter.get(
  "/:code",
  handle(async (req, res) => {
    res.json(await roomInfo(await room(req), me(req)));
  }),
);

const Patch = z.object({
  name: z.string().trim().min(3).max(60).optional(),
  type: z.enum(TYPES).optional(),
  topic: z.string().trim().max(120).nullish(),
  scheduledAt: z.number().int().positive().nullish(),
});

/** PATCH /rooms/:code (host / moderator) → RoomInfo; pushes room.updated. */
roomsRouter.patch(
  "/:code",
  handle(async (req, res) => {
    const r = await room(req);
    await updateRoom(r, me(req), Patch.parse(req.body ?? {}));
    res.json(await roomInfo(await findRoom(r.id), me(req)));
  }),
);

/** DELETE /rooms/:code — host closes the room. */
roomsRouter.delete(
  "/:code",
  handle(async (req, res) => {
    const r = await room(req);
    await closeRoom(r, me(req));
    res.json({ ok: true });
  }),
);

/** POST /rooms/:code/join → RoomInfo. 410 closed, 403 kicked, 409 room_full. */
roomsRouter.post(
  "/:code/join",
  handle(async (req, res) => {
    const r = await room(req);
    await joinRoom(r, me(req));
    res.json(await roomInfo(r, me(req)));
  }),
);

/** POST /rooms/:code/leave → { ok } */
roomsRouter.post(
  "/:code/leave",
  handle(async (req, res) => {
    await leaveRoom(await room(req), me(req));
    res.json({ ok: true });
  }),
);

/** POST /rooms/:code/token → RoomTokenResponse. 503 livekit_disabled, 403 not_member, 409 not_started, 410 closed. */
roomsRouter.post(
  "/:code/token",
  handle(async (req, res) => {
    if (!livekitEnabled()) throw new HttpError(503, "livekit_disabled");
    const t = await tokenFor(await room(req), me(req));
    res.json({ url: config.LIVEKIT_URL, ...t });
  }),
);

/** POST /rooms/:code/members/:userId { action: promote|demote|kick|mute } → RoomInfo */
roomsRouter.post(
  "/:code/members/:userId",
  handle(async (req, res) => {
    const r = await room(req);
    const { action } = z.object({ action: z.enum(["promote", "demote", "kick", "mute"]) }).parse(req.body);
    const target = z.string().uuid().parse(req.params.userId);
    await moderate(r, me(req), target, action);
    res.json(await roomInfo(r, me(req)));
  }),
);

/** GET /rooms/:code/messages?before=&limit= → { messages (oldest → newest), hasMore } */
roomsRouter.get(
  "/:code/messages",
  handle(async (req, res) => {
    const limit = z.coerce.number().int().min(1).max(100).default(50).parse(req.query.limit ?? undefined);
    const before = typeof req.query.before === "string" ? req.query.before : undefined;
    res.json(await messages(await room(req), me(req), before, limit));
  }),
);

/** POST /rooms/:code/messages { text } → 201 RoomMessage (+ room.message to everyone in the room). */
roomsRouter.post(
  "/:code/messages",
  handle(async (req, res) => {
    const { text } = z.object({ text: z.string().trim().min(1).max(1000) }).parse(req.body);
    res.status(201).json(await sendMessage(await room(req), me(req), text));
  }),
);

/**
 * LiveKit webhook (configured in livekit.yaml → http://127.0.0.1:<PORT>/api/livekit/webhook).
 * Body is `application/webhook+json`, signed: Authorization = JWT (API key/secret) carrying the body's sha256.
 */
export const livekitWebhook = Router();
livekitWebhook.post(
  "/",
  express.raw({ type: "*/*", limit: "1mb" }),
  wrap(async (req, res) => {
    const receiver = webhookReceiver();
    if (!receiver) return res.status(503).json({ error: "livekit_disabled" });
    const body = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : JSON.stringify(req.body ?? {});
    let ev;
    try {
      ev = await receiver.receive(body, req.get("authorization") ?? undefined);
    } catch {
      return res.status(401).json({ error: "invalid_signature" });
    }
    await onLivekitEvent(ev as Parameters<typeof onLivekitEvent>[0]);
    res.json({ ok: true });
  }),
);
