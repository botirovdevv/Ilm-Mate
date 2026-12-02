// Study rooms (PRD §7): create / list / join / leave, roles, moderation, chat, LiveKit presence.
// Membership row per (room, user): `left_at` null = in the room (counts toward capacity), `kicked_at` = banned,
// `live` = connected to the LiveKit call (webhook). The host row always exists with role "host".
import { randomInt } from "node:crypto";
import { and, asc, desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { db, schema } from "../db/index.js";
import type { RoomInfo, RoomMemberInfo, RoomMessage, RoomRole, RoomStatus, RoomType, RoomUser } from "../contract/events.js";
import { emitToUser } from "../realtime/hub.js";
import { HttpError } from "../notebooks/notebooks.js";
import { isMinor } from "../social/privacy.js";
import { lk, mediaToken, permissionFor } from "./livekit.js";
import { TrackSource } from "livekit-server-sdk";

const R = schema.rooms;
const M = schema.roomMembers;
const MSG = schema.roomMessages;
const U = schema.users;

type RoomRow = typeof R.$inferSelect;

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newCode = () => Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");

const ROLE_ORDER: Record<RoomRole, number> = { host: 0, moderator: 1, member: 2 };
const ms = (d: Date | null) => (d ? d.getTime() : null);
const userOf = (u: { id: string; username: string; name: string; avatarColor: string }): RoomUser => ({
  id: u.id,
  username: u.username,
  name: u.name,
  avatarColor: u.avatarColor,
});

export function statusOf(r: RoomRow, now = Date.now()): RoomStatus {
  if (r.closedAt) return "closed";
  if (r.scheduledAt && r.scheduledAt.getTime() > now) return "scheduled";
  return "open";
}

/** Finds a room by code (case-insensitive) or uuid. */
export async function findRoom(key: string): Promise<RoomRow> {
  const k = key.trim();
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(k);
  const row = await db.query.rooms.findFirst({ where: isUuid ? eq(R.id, k) : eq(R.code, k.toUpperCase()) });
  if (!row) throw new HttpError(404, "not_found");
  return row;
}

async function membersOf(roomIds: string[]) {
  if (!roomIds.length) return new Map<string, RoomMemberInfo[]>();
  const rows = await db
    .select({ roomId: M.roomId, role: M.role, live: M.live, joinedAt: M.joinedAt, id: U.id, username: U.username, name: U.name, avatarColor: U.avatarColor })
    .from(M)
    .innerJoin(U, eq(U.id, M.userId))
    .where(and(inArray(M.roomId, roomIds), isNull(M.leftAt), isNull(M.kickedAt)))
    .orderBy(asc(M.joinedAt));
  const out = new Map<string, RoomMemberInfo[]>();
  for (const r of rows) {
    const list = out.get(r.roomId) ?? [];
    list.push({ ...userOf(r), role: r.role, live: r.live, joinedAt: r.joinedAt.getTime() });
    out.set(r.roomId, list);
  }
  for (const list of out.values()) list.sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || a.joinedAt - b.joinedAt);
  return out;
}

async function hostsOf(rows: RoomRow[]) {
  const ids = [...new Set(rows.map((r) => r.hostId))];
  if (!ids.length) return new Map<string, RoomUser>();
  const us = await db.select({ id: U.id, username: U.username, name: U.name, avatarColor: U.avatarColor }).from(U).where(inArray(U.id, ids));
  return new Map(us.map((u) => [u.id, userOf(u)]));
}

function toInfo(r: RoomRow, members: RoomMemberInfo[], host: RoomUser | undefined, viewerId: string): RoomInfo {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    type: r.type,
    subjectId: r.subjectId,
    topic: r.topic,
    visibility: r.visibility,
    approval: r.approval,
    capacity: r.capacity,
    scheduledAt: ms(r.scheduledAt),
    status: statusOf(r),
    host: host ?? { id: r.hostId, username: "?", name: "?", avatarColor: "#888888" },
    members,
    memberCount: members.length,
    liveCount: members.filter((m) => m.live).length,
    myRole: members.find((m) => m.id === viewerId)?.role ?? null,
    createdAt: r.createdAt.getTime(),
  };
}

export async function roomInfos(rows: RoomRow[], viewerId: string): Promise<RoomInfo[]> {
  const [members, hosts] = await Promise.all([membersOf(rows.map((r) => r.id)), hostsOf(rows)]);
  return rows.map((r) => toInfo(r, members.get(r.id) ?? [], hosts.get(r.hostId), viewerId));
}

export async function roomInfo(r: RoomRow, viewerId: string): Promise<RoomInfo> {
  return (await roomInfos([r], viewerId))[0];
}

/** Pushes `room.updated` to everyone currently in the room, each from their own perspective. */
export async function broadcastRoom(roomId: string, alsoTo: string[] = []) {
  const r = await db.query.rooms.findFirst({ where: eq(R.id, roomId) });
  if (!r) return;
  const [members, hosts] = await Promise.all([membersOf([r.id]), hostsOf([r])]);
  const list = members.get(r.id) ?? [];
  const host = hosts.get(r.hostId);
  for (const uid of new Set([...list.map((m) => m.id), ...alsoTo])) emitToUser(uid, "room.updated", toInfo(r, list, host, uid));
}

// ---------- List / create ----------
/** Empty public rooms disappear from the list after this long (unless scheduled in the future). */
const STALE_EMPTY_MS = 6 * 3600_000;

/** Public open rooms + rooms I am in (incl. private). Busiest first. */
export async function listRooms(viewerId: string, scope: "all" | "mine"): Promise<RoomInfo[]> {
  const mine = db.select({ id: M.roomId }).from(M).where(and(eq(M.userId, viewerId), isNull(M.leftAt), isNull(M.kickedAt)));
  const rows = await db
    .select()
    .from(R)
    .where(
      and(
        isNull(R.closedAt),
        scope === "mine"
          ? or(inArray(R.id, mine), eq(R.hostId, viewerId))
          : or(and(eq(R.visibility, "public"), eq(R.approval, "approved")), inArray(R.id, mine), eq(R.hostId, viewerId)),
      ),
    )
    .orderBy(desc(R.updatedAt))
    .limit(200);
  const infos = await roomInfos(rows, viewerId);
  const now = Date.now();
  return infos
    .filter((i) => i.myRole || i.host.id === viewerId || i.memberCount > 0 || (i.scheduledAt ?? 0) > now || now - i.createdAt < STALE_EMPTY_MS)
    .sort((a, b) => b.liveCount - a.liveCount || b.memberCount - a.memberCount || b.createdAt - a.createdAt)
    .slice(0, 100);
}

export async function createRoom(
  hostId: string,
  p: { name: string; type: RoomType; subjectId: string; topic?: string | null; visibility: "public" | "private"; capacity: number; scheduledAt?: number | null },
) {
  const open = await db.$count(R, and(eq(R.hostId, hostId), isNull(R.closedAt)));
  if (open >= 10) throw new HttpError(429, "too_many_rooms", { max: 10 });
  const host = await db.query.users.findFirst({ where: eq(schema.users.id, hostId) });
  const staff = host && ["moderator", "admin", "teacher"].includes(host.role);
  const approval = p.visibility === "public" && host && !staff && isMinor(host) ? ("pending" as const) : ("approved" as const);
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await db.transaction(async (tx) => {
        const [room] = await tx
          .insert(R)
          .values({
            code: newCode(),
            name: p.name,
            type: p.type,
            subjectId: p.subjectId,
            topic: p.topic || null,
            visibility: p.visibility,
            approval,
            capacity: p.capacity,
            hostId,
            scheduledAt: p.scheduledAt ? new Date(p.scheduledAt) : null,
          })
          .returning();
        await tx.insert(M).values({ roomId: room.id, userId: hostId, role: "host" });
        return room;
      });
    } catch (e) {
      if ((e as { code?: string }).code === "23505" && attempt < 4) continue; // code collision
      throw e;
    }
  }
  throw new HttpError(500, "internal");
}

export async function updateRoom(r: RoomRow, actorId: string, p: { name?: string; type?: RoomType; topic?: string | null; scheduledAt?: number | null }) {
  const role = await activeRole(r.id, actorId);
  if (role !== "host" && role !== "moderator") throw new HttpError(403, "forbidden");
  if (r.closedAt) throw new HttpError(410, "closed");
  await db
    .update(R)
    .set({
      ...(p.name !== undefined ? { name: p.name } : {}),
      ...(p.type !== undefined ? { type: p.type } : {}),
      ...(p.topic !== undefined ? { topic: p.topic || null } : {}),
      ...(p.scheduledAt !== undefined ? { scheduledAt: p.scheduledAt ? new Date(p.scheduledAt) : null } : {}),
      updatedAt: new Date(),
    })
    .where(eq(R.id, r.id));
  await broadcastRoom(r.id);
}

// ---------- Membership ----------
async function memberRow(roomId: string, userId: string) {
  return db.query.roomMembers.findFirst({ where: and(eq(M.roomId, roomId), eq(M.userId, userId)) });
}

/** Role when the user is currently in the room, else null. */
export async function activeRole(roomId: string, userId: string): Promise<RoomRole | null> {
  const m = await memberRow(roomId, userId);
  return m && !m.leftAt && !m.kickedAt ? m.role : null;
}

/**
 * Joins (or re-enters) a room. Private rooms need only the code (the code is the invite).
 * 410 closed, 403 kicked, 409 room_full. The host can always re-enter.
 */
export async function joinRoom(r: RoomRow, userId: string) {
  if (r.closedAt) throw new HttpError(410, "closed");
  await db.transaction(async (tx) => {
    // Serialize joins per room so the capacity check holds.
    await tx.execute(sql`select id from rooms where id = ${r.id} for update`);
    const m = await tx.query.roomMembers.findFirst({ where: and(eq(M.roomId, r.id), eq(M.userId, userId)) });
    if (m?.kickedAt) throw new HttpError(403, "kicked");
    if (m && !m.leftAt) return;
    if (r.hostId !== userId) {
      const inRoom = await tx.$count(M, and(eq(M.roomId, r.id), isNull(M.leftAt), isNull(M.kickedAt)));
      if (inRoom >= r.capacity) throw new HttpError(409, "room_full", { capacity: r.capacity });
    }
    if (m) await tx.update(M).set({ leftAt: null, joinedAt: new Date() }).where(and(eq(M.roomId, r.id), eq(M.userId, userId)));
    else await tx.insert(M).values({ roomId: r.id, userId, role: r.hostId === userId ? "host" : "member" });
    await tx.update(R).set({ updatedAt: new Date() }).where(eq(R.id, r.id));
  });
  await broadcastRoom(r.id);
}

export async function leaveRoom(r: RoomRow, userId: string) {
  const res = await db
    .update(M)
    .set({ leftAt: new Date(), live: false })
    .where(and(eq(M.roomId, r.id), eq(M.userId, userId), isNull(M.leftAt)))
    .returning({ userId: M.userId });
  if (res.length) {
    await lk((s) => s.removeParticipant(r.id, userId));
    await broadcastRoom(r.id, [userId]);
  }
}

/** Host closes the room: no more joins/tokens, everyone is disconnected from the call. */
export async function closeRoom(r: RoomRow, actorId: string) {
  if (r.hostId !== actorId) throw new HttpError(403, "forbidden");
  if (r.closedAt) return;
  const members = (await membersOf([r.id])).get(r.id) ?? [];
  await db.update(R).set({ closedAt: new Date(), updatedAt: new Date() }).where(eq(R.id, r.id));
  await db.update(M).set({ leftAt: new Date(), live: false }).where(and(eq(M.roomId, r.id), isNull(M.leftAt)));
  await lk((s) => s.deleteRoom(r.id));
  await broadcastRoom(r.id, members.map((m) => m.id));
}

export async function moderate(r: RoomRow, actorId: string, targetId: string, action: "promote" | "demote" | "kick" | "mute") {
  if (r.closedAt) throw new HttpError(410, "closed");
  const actor = await activeRole(r.id, actorId);
  if (actor !== "host" && actor !== "moderator") throw new HttpError(403, "forbidden");
  if (targetId === actorId) throw new HttpError(400, "self");
  const target = await memberRow(r.id, targetId);
  if (!target || target.kickedAt || target.leftAt) throw new HttpError(404, "not_member");
  if (target.role === "host" || (actor === "moderator" && target.role === "moderator")) throw new HttpError(403, "forbidden");

  if (action === "promote" || action === "demote") {
    if (actor !== "host") throw new HttpError(403, "forbidden");
    const role = action === "promote" ? "moderator" : "member";
    await db.update(M).set({ role }).where(and(eq(M.roomId, r.id), eq(M.userId, targetId)));
    // New grants take effect on the next token; update the live permission right away.
    await lk((s) => s.updateParticipant(r.id, targetId, undefined, permissionFor(role, r.type)));
  } else if (action === "kick") {
    await db.update(M).set({ kickedAt: new Date(), leftAt: new Date(), live: false }).where(and(eq(M.roomId, r.id), eq(M.userId, targetId)));
    await lk((s) => s.removeParticipant(r.id, targetId));
    emitToUser(targetId, "room.kicked", { roomId: r.id, code: r.code });
  } else {
    const s = await lk((svc) => svc.getParticipant(r.id, targetId));
    if (!s) throw new HttpError(409, "not_live");
    for (const t of s.tracks.filter((t) => t.source === TrackSource.MICROPHONE && !t.muted)) {
      await lk((svc) => svc.mutePublishedTrack(r.id, targetId, t.sid, true));
    }
  }
  await broadcastRoom(r.id);
}

// ---------- Media token ----------
export async function tokenFor(r: RoomRow, userId: string) {
  if (r.closedAt) throw new HttpError(410, "closed");
  const role = await activeRole(r.id, userId);
  if (!role) throw new HttpError(403, "not_member");
  if (role === "member" && r.scheduledAt && r.scheduledAt.getTime() > Date.now()) {
    throw new HttpError(409, "not_started", { startsAt: r.scheduledAt.getTime() });
  }
  const u = await db.query.users.findFirst({ where: eq(U.id, userId) });
  if (!u) throw new HttpError(404, "user_not_found");
  const t = await mediaToken({
    roomName: r.id,
    identity: u.id,
    name: u.name,
    metadata: { username: u.username, avatarColor: u.avatarColor, role },
    role,
    type: r.type,
  });
  return { identity: u.id, role, token: t.token, canPublishSources: t.sources, expiresAt: t.expiresAt };
}

// ---------- LiveKit webhook ----------
/**
 * participant_joined / participant_left (+ connection_aborted) / room_finished → `live` flags + membership
 * (room presence = call presence). LiveKit sends participant_joined only once media (ICE) is connected.
 */
export async function onLivekitEvent(ev: { event: string; room?: { name: string }; participant?: { identity: string } }) {
  const roomId = ev.room?.name;
  if (!roomId || !/^[0-9a-f-]{36}$/i.test(roomId)) return;
  const userId = ev.participant?.identity;
  if (ev.event === "participant_joined" && userId && /^[0-9a-f-]{36}$/i.test(userId)) {
    // A reconnect after participant_left re-enters the room (unless kicked or the room is closed).
    const r = await db.query.rooms.findFirst({ where: eq(R.id, roomId) });
    if (!r || r.closedAt) return;
    const res = await db
      .update(M)
      .set({ live: true, leftAt: null })
      .where(and(eq(M.roomId, roomId), eq(M.userId, userId), isNull(M.kickedAt)))
      .returning({ userId: M.userId });
    if (res.length) await broadcastRoom(roomId);
  } else if (ev.event === "participant_connection_aborted" && userId && /^[0-9a-f-]{36}$/i.test(userId)) {
    // Media never connected (firewall / ICE failure): not live, but still in the room (chat keeps working).
    const res = await db.update(M).set({ live: false }).where(and(eq(M.roomId, roomId), eq(M.userId, userId), eq(M.live, true))).returning({ userId: M.userId });
    if (res.length) await broadcastRoom(roomId);
  } else if (ev.event === "participant_left" && userId && /^[0-9a-f-]{36}$/i.test(userId)) {
    const res = await db
      .update(M)
      .set({ live: false, leftAt: new Date() })
      .where(and(eq(M.roomId, roomId), eq(M.userId, userId), or(eq(M.live, true), isNull(M.leftAt))))
      .returning({ userId: M.userId });
    if (res.length) await broadcastRoom(roomId, [userId]);
  } else if (ev.event === "room_finished") {
    const res = await db.update(M).set({ live: false }).where(and(eq(M.roomId, roomId), eq(M.live, true))).returning({ userId: M.userId });
    if (res.length) await broadcastRoom(roomId);
  }
}

// ---------- Chat ----------
const recent = new Map<string, number[]>();
/** 10 messages per 10 s per user per room (in memory). */
function rateLimited(key: string) {
  const now = Date.now();
  const list = (recent.get(key) ?? []).filter((t) => now - t < 10_000);
  if (list.length >= 10) return true;
  list.push(now);
  recent.set(key, list);
  return false;
}

const toMessage = (m: { id: string; roomId: string; text: string; createdAt: Date }, code: string, from: RoomUser): RoomMessage => ({
  id: m.id,
  roomId: m.roomId,
  code,
  from,
  text: m.text,
  at: m.createdAt.getTime(),
});

export async function sendMessage(r: RoomRow, userId: string, text: string) {
  if (r.closedAt) throw new HttpError(410, "closed");
  if (!(await activeRole(r.id, userId))) throw new HttpError(403, "not_member");
  if (rateLimited(`${r.id}:${userId}`)) throw new HttpError(429, "too_many_messages");
  const u = await db.query.users.findFirst({ where: eq(U.id, userId) });
  const [row] = await db.insert(MSG).values({ roomId: r.id, userId, text }).returning();
  const msg = toMessage(row, r.code, userOf(u!));
  const members = (await membersOf([r.id])).get(r.id) ?? [];
  for (const m of members) emitToUser(m.id, "room.message", msg);
  return msg;
}

/** History page, oldest → newest. Only for members in the room. */
export async function messages(r: RoomRow, userId: string, before: string | undefined, limit: number) {
  if (!(await activeRole(r.id, userId))) throw new HttpError(403, "not_member");
  let cursor: Date | null = null;
  if (before) cursor = (await db.query.roomMessages.findFirst({ where: and(eq(MSG.id, before), eq(MSG.roomId, r.id)) }))?.createdAt ?? null;
  const rows = await db
    .select({ id: MSG.id, roomId: MSG.roomId, text: MSG.text, createdAt: MSG.createdAt, uid: U.id, username: U.username, name: U.name, avatarColor: U.avatarColor })
    .from(MSG)
    .innerJoin(U, eq(U.id, MSG.userId))
    .where(and(eq(MSG.roomId, r.id), cursor ? lt(MSG.createdAt, cursor) : undefined))
    .orderBy(desc(MSG.createdAt))
    .limit(limit + 1);
  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit).reverse();
  return { messages: page.map((m) => toMessage(m, r.code, userOf({ ...m, id: m.uid }))), hasMore };
}
