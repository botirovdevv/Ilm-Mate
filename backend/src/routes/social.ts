// Social REST (PRD §5.2–5.5): friends, 1:1 direct messages, notifications, unread counters.
// Live delivery goes over Socket.IO (`message.new`, `message.read`, `notification.new`; see contract/events.ts).
import { Router } from "express";
import { z } from "zod";
import { and, asc, eq, inArray, ne, notInArray, or, sql } from "drizzle-orm";
import { db, schema } from "../db/index.js";
import { authRequired } from "../auth.js";
import { publicUser, type DbUser } from "../login/accounts.js";
import { PROVISIONAL_RD } from "../rating/glicko.js";
import { createChallenge, findChallenge, statusOf } from "../realtime/challenges.js";
import type { ChatChallenge } from "../contract/events.js";
import type { DuelMode } from "../contract/domain.js";
import { history, listConversations, markRead, sendMessage, unreadMessages } from "../social/messages.js";
import {
  duelLabel,
  listNotifications,
  markNotificationsRead,
  notifyChallengeLink,
  notifyFriendAccepted,
  notifyFriendRequest,
  unreadNotifications,
} from "../social/notifications.js";
import { wrap } from "./wrap.js";
import { canChallenge, canMessage, canSendFriendRequest } from "../social/privacy.js";
import { rateLimit } from "../lib/rate-limit.js";

export const social = Router();
const SUBJECTS = ["math", "physics", "uzlang", "history"] as const;
const F = schema.friendships;

// ---------- Helpers ----------
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `:peer` path params accept a user id (uuid) or a username. */
async function resolveUser(peer: string) {
  const where = UUID_RE.test(peer) ? eq(schema.users.id, peer) : eq(schema.users.username, peer.toLowerCase());
  return db.query.users.findFirst({ where });
}

/** Public user + compact ratings (no history) — what friend rows, conversation peers and suggestions show. */
export async function userCards(users: DbUser[], opts: { withLastSeen?: boolean } = {}) {
  if (!users.length) return [];
  const rows = await db.select().from(schema.ratings).where(inArray(schema.ratings.userId, users.map((u) => u.id)));
  return users.map((u) => ({
    ...publicUser(u, opts),
    ratings: rows
      .filter((r) => r.userId === u.id)
      .map((r) => ({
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
        history: [] as number[],
      })),
  }));
}

async function cardsById(ids: string[], opts: { withLastSeen?: boolean } = {}) {
  const unique = [...new Set(ids)];
  const users = unique.length ? await db.select().from(schema.users).where(inArray(schema.users.id, unique)) : [];
  return new Map((await userCards(users, opts)).map((c) => [c.id, c]));
}

const between = (a: string, b: string) => or(and(eq(F.requesterId, a), eq(F.addresseeId, b)), and(eq(F.requesterId, b), eq(F.addresseeId, a)));

async function relation(me: string, other: string) {
  return db.select().from(F).where(between(me, other));
}

export async function friendIds(userId: string) {
  const rows = await db
    .select()
    .from(F)
    .where(and(eq(F.status, "accepted"), or(eq(F.requesterId, userId), eq(F.addresseeId, userId))));
  return rows.map((r) => (r.requesterId === userId ? r.addresseeId : r.requesterId));
}

async function areFriends(a: string, b: string) {
  return (await relation(a, b)).some((r) => r.status === "accepted");
}

const me = (id: string) => db.query.users.findFirst({ where: eq(schema.users.id, id) }) as Promise<DbUser>;

// ---------- Friends (PRD §5.2) ----------
/**
 * Friend rows from my side: status accepted / incoming / outgoing / blocked (blocked = I blocked them;
 * rows where the other side blocked me are hidden). `h2h` counts finished duels between us from my side.
 */
social.get(
  "/friends",
  authRequired,
  wrap(async (req, res) => {
    const myId = req.user!.id;
    const rows = await db
      .select()
      .from(F)
      .where(or(eq(F.requesterId, myId), eq(F.addresseeId, myId)));
    const visible = rows.filter((r) => !(r.status === "blocked" && r.requesterId !== myId));
    const ids = visible.map((r) => (r.requesterId === myId ? r.addresseeId : r.requesterId));
    const cards = await cardsById(ids);
    const friendCards = await cardsById(visible.filter((r) => r.status === "accepted").map((r) => (r.requesterId === myId ? r.addresseeId : r.requesterId)), { withLastSeen: true });
    for (const [id, c] of friendCards) cards.set(id, c);
    const h2h = ids.length
      ? await db.execute<{ other: string; w: number; l: number; d: number }>(sql`
          select o.user_id as other,
                 count(*) filter (where m.outcome = 'win')::int as w,
                 count(*) filter (where m.outcome = 'loss')::int as l,
                 count(*) filter (where m.outcome = 'draw')::int as d
          from ${schema.duelPlayers} m
          join ${schema.duelPlayers} o on o.duel_id = m.duel_id and o.user_id <> m.user_id
          where m.user_id = ${myId} and o.user_id in (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})
          group by o.user_id`)
      : { rows: [] };
    const h2hBy = new Map(h2h.rows.map((r) => [r.other, { w: r.w, l: r.l, d: r.d }]));
    res.json(
      visible
        .map((r) => {
          const otherId = r.requesterId === myId ? r.addresseeId : r.requesterId;
          const status = r.status === "pending" ? (r.requesterId === myId ? "outgoing" : "incoming") : r.status;
          return { user: cards.get(otherId), status, since: r.createdAt, h2h: h2hBy.get(otherId) ?? { w: 0, l: 0, d: 0 } };
        })
        .filter((r) => r.user),
    );
  }),
);

/** People to add: humans near my math/blitz rating with no relation to me yet. */
social.get(
  "/friends/suggestions",
  authRequired,
  wrap(async (req, res) => {
    const myId = req.user!.id;
    const limit = z.coerce.number().int().min(1).max(30).default(8).parse(req.query.limit);
    const rel = await db
      .select()
      .from(F)
      .where(or(eq(F.requesterId, myId), eq(F.addresseeId, myId)));
    const exclude = [myId, ...rel.map((r) => (r.requesterId === myId ? r.addresseeId : r.requesterId))];
    const mine = await db.query.ratings.findFirst({ where: and(eq(schema.ratings.userId, myId), eq(schema.ratings.subjectId, "math"), eq(schema.ratings.mode, "blitz")) });
    const target = mine?.rating ?? 1200;
    const rows = await db
      .select({ u: schema.users })
      .from(schema.users)
      .innerJoin(schema.ratings, and(eq(schema.ratings.userId, schema.users.id), eq(schema.ratings.subjectId, "math"), eq(schema.ratings.mode, "blitz")))
      .where(and(ne(schema.users.role, "bot"), eq(schema.users.usernameSet, true), notInArray(schema.users.id, exclude)))
      .orderBy(asc(sql`abs(${schema.ratings.rating} - ${target})`))
      .limit(limit);
    res.json(await userCards(rows.map((r) => r.u)));
  }),
);

/** Send a request. If they already asked me, this accepts it (mutual request). */
social.post(
  "/friends/:peer",
  authRequired,
  rateLimit(30, 60 * 60_000, "friend.request"),
  wrap(async (req, res) => {
    const myId = req.user!.id;
    const other = await resolveUser(String(req.params.peer));
    if (!other || other.id === myId || other.role === "bot") return res.status(404).json({ error: "not_found" });
    const rows = await relation(myId, other.id);
    if (rows.some((r) => r.status === "blocked")) return res.status(403).json({ error: "blocked" });
    if (rows.some((r) => r.status === "accepted")) return res.json({ ok: true, status: "accepted" });
    if (rows.some((r) => r.requesterId === myId)) return res.json({ ok: true, status: "outgoing" });
    const self = await me(myId);
    if (rows.some((r) => r.requesterId === other.id && r.status === "pending")) {
      await db.update(F).set({ status: "accepted" }).where(and(eq(F.requesterId, other.id), eq(F.addresseeId, myId)));
      await notifyFriendAccepted(other.id, self);
      return res.json({ ok: true, status: "accepted" });
    }
    // Their privacy setting decides who may ask (everyone / friends of friends / nobody).
    if (!(await canSendFriendRequest(myId, other))) return res.status(403).json({ error: "requests_closed" });
    const [row] = await db.insert(F).values({ requesterId: myId, addresseeId: other.id }).onConflictDoNothing().returning();
    if (row) await notifyFriendRequest(other.id, self);
    res.json({ ok: true, status: "outgoing" });
  }),
);

social.post(
  "/friends/:peer/accept",
  authRequired,
  wrap(async (req, res) => {
    const myId = req.user!.id;
    const other = await resolveUser(String(req.params.peer));
    if (!other) return res.status(404).json({ error: "not_found" });
    const [row] = await db
      .update(F)
      .set({ status: "accepted" })
      .where(and(eq(F.requesterId, other.id), eq(F.addresseeId, myId), eq(F.status, "pending")))
      .returning();
    if (!row) return res.status(404).json({ error: "no_request" });
    await notifyFriendAccepted(other.id, await me(myId));
    res.json({ ok: true, status: "accepted" });
  }),
);

/** I block them: replaces any friendship/request; they can no longer message or re-request me. */
social.post(
  "/friends/:peer/block",
  authRequired,
  wrap(async (req, res) => {
    const myId = req.user!.id;
    const other = await resolveUser(String(req.params.peer));
    if (!other || other.id === myId) return res.status(404).json({ error: "not_found" });
    await db.transaction(async (tx) => {
      await tx.delete(F).where(between(myId, other.id));
      await tx.insert(F).values({ requesterId: myId, addresseeId: other.id, status: "blocked" });
    });
    res.json({ ok: true, status: "blocked" });
  }),
);

/** Unfriend, cancel my request, decline theirs, or unblock (my block). A block by the other side stays. */
social.delete(
  "/friends/:peer",
  authRequired,
  wrap(async (req, res) => {
    const myId = req.user!.id;
    const other = await resolveUser(String(req.params.peer));
    if (!other) return res.status(404).json({ error: "not_found" });
    await db.delete(F).where(and(between(myId, other.id), sql`not (${F.status} = 'blocked' and ${F.requesterId} = ${other.id})`));
    res.json({ ok: true });
  }),
);

// ---------- Direct messages (PRD §5.3) ----------
/** Per-user send limit (in memory): 20 messages per 10 s. */
const sendLog = new Map<string, number[]>();
function tooFast(userId: string) {
  const now = Date.now();
  const recent = (sendLog.get(userId) ?? []).filter((t) => now - t < 10_000);
  recent.push(now);
  sendLog.set(userId, recent);
  return recent.length > 20;
}

/** Conversation list, newest first: `{ conversationId, peer, unread, lastMessage, readAt }`. */
social.get(
  "/messages",
  authRequired,
  wrap(async (req, res) => {
    const list = await listConversations(req.user!.id);
    const cards = await cardsById(list.map((c) => c.peerId));
    res.json(list.filter((c) => cards.has(c.peerId)).map(({ peerId, ...c }) => ({ ...c, peer: cards.get(peerId)! })));
  }),
);

/** History with one user, oldest → newest. `before` = message id cursor; `hasMore` = older pages exist. */
social.get(
  "/messages/:peer",
  authRequired,
  wrap(async (req, res) => {
    const q = z.object({ before: z.string().uuid().optional(), limit: z.coerce.number().int().min(1).max(100).default(30) }).parse(req.query);
    const other = await resolveUser(String(req.params.peer));
    if (!other) return res.status(404).json({ error: "not_found" });
    const page = await history(req.user!.id, other.id, q);
    const [peer] = await userCards([other], { withLastSeen: await areFriends(req.user!.id, other.id) });
    res.json({ ...page, peer });
  }),
);

const sendBody = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("text"), text: z.string().trim().min(1).max(1000) }),
  z.object({
    kind: z.literal("duel_invite"),
    /** Attach an existing open challenge of mine… */
    code: z.string().min(4).max(12).optional(),
    /** …or let the server create a fresh one. */
    challenge: z.object({ subjectId: z.enum(SUBJECTS), mode: z.enum(["bullet", "blitz", "rapid"]), rated: z.boolean().default(false) }).optional(),
  }),
]);

/**
 * Send a message to a friend (403 `not_friends` otherwise). `duel_invite` carries a `/d/:code` challenge
 * (server-created unless `code` is given) and also creates a `duel_invite` notification for the friend.
 */
social.post(
  "/messages/:peer",
  authRequired,
  wrap(async (req, res) => {
    const myId = req.user!.id;
    const body = sendBody.parse({ kind: "text", ...req.body });
    const other = await resolveUser(String(req.params.peer));
    if (!other || other.id === myId) return res.status(404).json({ error: "not_found" });
    // Friends only — except adults who opted in to messages from strangers (never minors: PRD §5.4).
    if (!(await canMessage(await me(myId), other))) return res.status(403).json({ error: "not_friends" });
    if (body.kind === "duel_invite" && !(await canChallenge(myId, other))) return res.status(403).json({ error: "challenges_closed" });
    if (tooFast(myId)) return res.status(429).json({ error: "too_many_requests" });

    if (body.kind === "text") return res.status(201).json(await sendMessage(myId, other.id, { kind: "text", text: body.text }));

    let row;
    if (body.code) {
      row = await findChallenge(body.code);
      if (!row || row.creatorId !== myId) return res.status(404).json({ error: "challenge_not_found" });
      if (statusOf(row) !== "open") return res.status(409).json({ error: "challenge_closed" });
    } else {
      const c = body.challenge ?? { subjectId: "math" as const, mode: "blitz" as const, rated: false };
      row = await createChallenge(myId, c.subjectId, c.mode, c.rated);
    }
    const challenge: ChatChallenge = { code: row.code, subjectId: row.subjectId, mode: row.mode as DuelMode, rated: row.rated, expiresAt: row.expiresAt.getTime() };
    const msg = await sendMessage(myId, other.id, { kind: "duel_invite", text: `Duelga taklif: ${duelLabel(row.subjectId, row.mode)}`, challenge });
    await notifyChallengeLink(other.id, await me(myId), challenge);
    res.status(201).json(msg);
  }),
);

social.post(
  "/messages/:peer/read",
  authRequired,
  wrap(async (req, res) => {
    const other = await resolveUser(String(req.params.peer));
    if (!other) return res.status(404).json({ error: "not_found" });
    const r = await markRead(req.user!.id, other.id);
    res.json({ ok: true, at: r?.at ?? null });
  }),
);

// ---------- Notifications (PRD §5.5) ----------
social.get(
  "/notifications",
  authRequired,
  wrap(async (req, res) => {
    const q = z.object({ before: z.string().uuid().optional(), limit: z.coerce.number().int().min(1).max(100).default(50) }).parse(req.query);
    res.json(await listNotifications(req.user!.id, q));
  }),
);

/** `{ ids? }` — mark those (or all, when omitted) as read. Returns the remaining unread count. */
social.post(
  "/notifications/read",
  authRequired,
  wrap(async (req, res) => {
    const body = z.object({ ids: z.array(z.string().uuid()).max(200).optional() }).parse(req.body ?? {});
    res.json({ ok: true, unread: await markNotificationsRead(req.user!.id, body.ids) });
  }),
);

/** Badge counters: unread messages (and conversations with unread) + unread notifications. */
social.get(
  "/unread",
  authRequired,
  wrap(async (req, res) => {
    const [m, n] = await Promise.all([unreadMessages(req.user!.id), unreadNotifications(req.user!.id)]);
    res.json({ messages: m.messages, conversations: m.conversations, notifications: n });
  }),
);
