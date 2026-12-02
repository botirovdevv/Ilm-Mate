// Moderation queue (PRD §3.7 / §4.11): reports on questions, users, chat messages, community posts / comments
// and rooms; anti-cheat flagged duels; pending questions; actions (dismiss, remove content, warn, temp / perma
// ban) with an audit log; admin stats, user list and platform roles. Routes: routes/moderation.ts.
import { and, count, desc, eq, gte, ilike, inArray, isNull, ne, notExists, or, sql } from "drizzle-orm";
import { db, schema } from "../db/index.js";
import type {
  ModPendingRoom,
  AdminStats,
  AdminUserRow,
  IntegrityReason,
  ModFlaggedDuel,
  ModLogEntry,
  ModPendingQuestion,
  ModReportAction,
  ModReportItem,
  ModSanction,
  ModSummary,
  ModUserDetail,
  ModUserRef,
  PlatformRole,
  ReportPayload,
  ReportStatus,
  ReportTargetType,
} from "../contract/events.js";
import { activeBan, activeBanWhere, setBan } from "./bans.js";
import { disconnectUser } from "../realtime/hub.js";
import { notify } from "../social/notifications.js";
import { closeRoom } from "../rooms/rooms.js";

const R = schema.reports;
const S = schema.userSanctions;
const U = schema.users;
const DP = schema.duelPlayers;
type UserRow = typeof U.$inferSelect;
type ReportRow = typeof R.$inferSelect;

export class ModError extends Error {
  constructor(
    public status: number,
    public code: string,
    public extra: Record<string, unknown> = {},
  ) {
    super(code);
  }
}
const fail = (status: number, code: string, extra?: Record<string, unknown>): never => {
  throw new ModError(status, code, extra);
};

export const STAFF_ROLES = new Set<UserRow["role"]>(["moderator", "admin"]);
/** Text a removed chat message is replaced with. */
export const REMOVED_MESSAGE = "[Xabar moderator tomonidan o‘chirildi]";
const REPORTS_PER_HOUR = 30;
const DAY_MS = 86_400_000;

// ---------------------------------------------------------------- users

/** Loads the user and checks the platform role; 403 `forbidden` otherwise. */
export async function requireRole(userId: string, roles: Set<UserRow["role"]>) {
  const u = await db.query.users.findFirst({ where: eq(U.id, userId) });
  if (!u || !roles.has(u.role)) fail(403, "forbidden");
  return u!;
}

async function warningCounts(ids: string[]) {
  if (!ids.length) return new Map<string, number>();
  const rows = await db
    .select({ userId: S.userId, n: count() })
    .from(S)
    .where(and(eq(S.kind, "warn"), inArray(S.userId, ids)))
    .groupBy(S.userId);
  return new Map(rows.map((r) => [r.userId, Number(r.n)]));
}

/** ModUserRef for each id (missing users are skipped). */
async function userRefs(ids: (string | null | undefined)[]): Promise<Map<string, ModUserRef>> {
  const uniq = [...new Set(ids.filter((x): x is string => !!x))];
  if (!uniq.length) return new Map();
  const rows = await db.select().from(U).where(inArray(U.id, uniq));
  const warns = await warningCounts(uniq);
  return new Map(rows.map((u) => [u.id, toRef(u, warns.get(u.id) ?? 0)]));
}

function toRef(u: UserRow, warnings: number): ModUserRef {
  return { id: u.id, username: u.username, name: u.name, avatarColor: u.avatarColor, role: u.role, ban: activeBan(u.id), warnings };
}

const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

/** A user by id or username. */
async function findUser(idOrName: string) {
  return db.query.users.findFirst({ where: isUuid(idOrName) ? eq(U.id, idOrName) : eq(U.username, idOrName.toLowerCase()) });
}

async function audit(actorId: string | null, action: string, targetType: string, targetId: string, userId: string | null, details: Record<string, unknown> = {}) {
  await db.insert(schema.moderationLog).values({ actorId, action, targetType, targetId, userId, details });
}

// ---------------------------------------------------------------- reports (any user)

const HIGH_CATEGORIES = new Set(["harassment", "sexual", "selfharm", "threat"]);
// Uzbek (Latin + Cyrillic), Russian and English words that point to bullying, sexual content, threats or self-harm.
const HIGH_WORDS =
  /(haqorat|bezori|tahqir|kamsit|jinsiy|behayo|yalang|18\+|tahdid|o[‘'`ʻ]?ldir|joniga|o[‘'`ʻ]?zini|pornograf|шантаж|угрож|угроз|убь|секс|порн|голы|оскорб|травл|суицид|самоуб|harass|bully|sexual|nude|porn|threat|kill|suicide|self.?harm|groom)/i;

export function severityOf(p: { category?: string; reason: string }): "high" | "normal" {
  return (p.category && HIGH_CATEGORIES.has(p.category)) || HIGH_WORDS.test(p.reason) ? "high" : "normal";
}

const recentReports = new Map<string, number[]>();
function rateLimit(userId: string) {
  const now = Date.now();
  const list = (recentReports.get(userId) ?? []).filter((t) => now - t < 3600_000);
  if (list.length >= REPORTS_PER_HOUR) fail(429, "too_many_reports");
  list.push(now);
  recentReports.set(userId, list);
}

/**
 * Files a report. The target must exist (404 `not_found`); own content / self → 400 `own`. A second open report
 * by the same person on the same target is a no-op (`duplicate`), so one user can't pull a question alone.
 * A question with 3 open-or-closed reports leaves duel picks (PRD §3.7) until a moderator dismisses them.
 */
export async function createReport(reporterId: string, p: ReportPayload): Promise<{ id: string; duplicate: boolean }> {
  let targetId = p.targetId.trim();
  let authorId: string | null = null;
  let snapshot: ReportRow["snapshot"] = null;

  switch (p.targetType) {
    case "question": {
      const q = await db.query.questions.findFirst({ where: eq(schema.questions.id, targetId) });
      if (!q) fail(404, "not_found");
      authorId = q!.authorId ?? null;
      break;
    }
    case "user": {
      const u = await findUser(targetId);
      if (!u || u.role === "bot") fail(404, "not_found");
      targetId = u!.id;
      authorId = u!.id;
      if (p.context === "chat") {
        const [a, b] = [reporterId, u!.id].sort();
        const conv = await db.query.conversations.findFirst({ where: and(eq(schema.conversations.userA, a), eq(schema.conversations.userB, b)) });
        if (conv) {
          const lines = await db
            .select({ text: schema.messages.text, at: schema.messages.createdAt })
            .from(schema.messages)
            .where(and(eq(schema.messages.conversationId, conv.id), eq(schema.messages.senderId, u!.id)))
            .orderBy(desc(schema.messages.createdAt))
            .limit(10);
          snapshot = { lines: lines.reverse().map((l) => ({ text: l.text, at: l.at.getTime() })) };
        }
      }
      break;
    }
    case "room": {
      const code = targetId.toUpperCase();
      const room = await db.query.rooms.findFirst({ where: isUuid(targetId) ? eq(schema.rooms.id, targetId) : eq(schema.rooms.code, code) });
      if (!room) fail(404, "not_found");
      targetId = room!.code;
      authorId = room!.hostId;
      snapshot = { text: room!.name };
      break;
    }
    case "message": {
      if (!isUuid(targetId)) fail(404, "not_found");
      const m = await db.query.messages.findFirst({ where: eq(schema.messages.id, targetId) });
      const conv = m ? await db.query.conversations.findFirst({ where: eq(schema.conversations.id, m.conversationId) }) : undefined;
      // Only someone in the conversation can see (and so report) a message.
      if (!m || !conv || (conv.userA !== reporterId && conv.userB !== reporterId)) fail(404, "not_found");
      authorId = m!.senderId;
      snapshot = { text: m!.text };
      break;
    }
    case "room_message": {
      if (!isUuid(targetId)) fail(404, "not_found");
      const m = await db.query.roomMessages.findFirst({ where: eq(schema.roomMessages.id, targetId) });
      // Only someone who is or was in the room could see the message.
      const member = m ? await db.query.roomMembers.findFirst({ where: and(eq(schema.roomMembers.roomId, m.roomId), eq(schema.roomMembers.userId, reporterId)) }) : undefined;
      if (!m || !member) fail(404, "not_found");
      const room = await db.query.rooms.findFirst({ where: eq(schema.rooms.id, m!.roomId) });
      authorId = m!.userId;
      snapshot = { text: m!.text, roomCode: room?.code };
      break;
    }
    case "post": {
      if (!isUuid(targetId)) fail(404, "not_found");
      const post = await db.query.communityPosts.findFirst({ where: eq(schema.communityPosts.id, targetId) });
      if (!post || post.removedAt) fail(404, "not_found");
      const c = await db.query.communities.findFirst({ where: eq(schema.communities.id, post!.communityId) });
      authorId = post!.authorId;
      snapshot = { text: post!.text, communitySlug: c?.slug };
      break;
    }
    case "comment": {
      if (!isUuid(targetId)) fail(404, "not_found");
      const cm = await db.query.communityComments.findFirst({ where: eq(schema.communityComments.id, targetId) });
      if (!cm || cm.removedAt) fail(404, "not_found");
      const post = await db.query.communityPosts.findFirst({ where: eq(schema.communityPosts.id, cm!.postId) });
      const c = post ? await db.query.communities.findFirst({ where: eq(schema.communities.id, post.communityId) }) : undefined;
      authorId = cm!.authorId;
      snapshot = { text: cm!.text, communitySlug: c?.slug, postId: cm!.postId };
      break;
    }
  }
  if (authorId === reporterId) fail(400, "own");

  const dup = await db.query.reports.findFirst({
    where: and(eq(R.reporterId, reporterId), eq(R.targetType, p.targetType), eq(R.targetId, targetId), eq(R.status, "open")),
  });
  if (dup) return { id: dup.id, duplicate: true };
  rateLimit(reporterId);

  const severity = severityOf(p);
  const [row] = await db
    .insert(R)
    .values({ reporterId, targetType: p.targetType, targetId, reason: p.reason.trim(), category: p.category ?? null, severity, contentAuthorId: authorId, snapshot })
    .returning();
  // Child-safety reports must be seen fast (PRD §5.4): every moderator / admin gets a notification.
  if (severity === "high") {
    const staff = await db.select({ id: schema.users.id }).from(schema.users).where(inArray(schema.users.role, ["moderator", "admin"]));
    await Promise.all(staff.filter((u) => u.id !== reporterId).map((u) => notify({ userId: u.id, kind: "moderation", text: "Shoshilinch shikoyat: tezda ko‘rib chiqing", href: "/mod" })));
  }
  if (p.targetType === "question") {
    await db.update(schema.questions).set({ reportCount: sql`${schema.questions.reportCount} + 1` }).where(eq(schema.questions.id, targetId));
  }
  return { id: row.id, duplicate: false };
}

// ---------------------------------------------------------------- queue reads

export async function summary(): Promise<ModSummary> {
  const [[r], [f], [p], [rm], [u]] = await Promise.all([
    db.select({ n: sql<number>`count(distinct (${R.targetType}, ${R.targetId}))::int` }).from(R).where(eq(R.status, "open")),
    db.select({ n: count() }).from(DP).where(and(eq(DP.suspicious, true), notReviewed())),
    db.select({ n: count() }).from(schema.questions).where(eq(schema.questions.status, "pending")),
    db.select({ n: count() }).from(schema.rooms).where(and(eq(schema.rooms.approval, "pending"), isNull(schema.rooms.closedAt))),
    db.select({ n: sql<number>`count(distinct (${R.targetType}, ${R.targetId}))::int` }).from(R).where(and(eq(R.status, "open"), eq(R.severity, "high"))),
  ]);
  return { reports: Number(r.n), flagged: Number(f.n), pending: Number(p.n), rooms: Number(rm.n), urgent: Number(u.n) };
}

// ---------------------------------------------------------------- open-room approval (PRD §5.4)

export async function listPendingRooms(limit: number): Promise<ModPendingRoom[]> {
  const rows = await db
    .select()
    .from(schema.rooms)
    .where(and(eq(schema.rooms.approval, "pending"), isNull(schema.rooms.closedAt)))
    .orderBy(schema.rooms.createdAt)
    .limit(limit);
  const refs = await userRefs(rows.map((r) => r.hostId));
  return rows
    .filter((r) => refs.has(r.hostId))
    .map((r) => ({ code: r.code, name: r.name, type: r.type, subjectId: r.subjectId, topic: r.topic, host: refs.get(r.hostId)!, createdAt: r.createdAt.getTime() }));
}

export async function decideRoom(actorId: string, code: string, approve: boolean) {
  const [row] = await db
    .update(schema.rooms)
    .set({ approval: approve ? "approved" : "rejected", updatedAt: new Date() })
    .where(and(eq(schema.rooms.code, code.toUpperCase()), eq(schema.rooms.approval, "pending")))
    .returning();
  if (!row) fail(404, "not_pending");
  await audit(actorId, approve ? "room.approve" : "room.reject", "room", row!.code, row!.hostId, { name: row!.name });
  await notify({
    userId: row!.hostId,
    kind: "moderation",
    text: approve ? `“${row!.name}” xonasi tasdiqlandi va ro‘yxatda ko‘rinadi` : `“${row!.name}” xonasi ochiq ro‘yxatga qo‘yilmadi (faqat kod orqali kirish mumkin)`,
    href: `/rooms/${row!.code}`,
  });
}

const keyOf = (r: { targetType: string; targetId: string }) => `${r.targetType}:${r.targetId}`;

/** Reports grouped by target. `open`: targets with open reports (most reported first, then newest); `all`: + closed, newest first. */
export async function listReports(opts: { status: "open" | "all"; limit: number }): Promise<ModReportItem[]> {
  const rows = await db
    .select()
    .from(R)
    .where(opts.status === "open" ? eq(R.status, "open") : undefined)
    .orderBy(desc(R.createdAt))
    .limit(opts.status === "open" ? 2000 : 500);
  const groups = new Map<string, ReportRow[]>();
  for (const r of rows) {
    const k = keyOf(r);
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  let list = [...groups.values()];
  // Open queue: high severity first, then most reported, then the one waiting longest.
  const high = (g: ReportRow[]) => (g.some((r) => r.severity === "high") ? 1 : 0);
  if (opts.status === "open") list.sort((a, b) => high(b) - high(a) || b.length - a.length || a[a.length - 1].createdAt.getTime() - b[b.length - 1].createdAt.getTime());
  list = list.slice(0, opts.limit);

  const questionIds = list.filter((g) => g[0].targetType === "question").map((g) => g[0].targetId);
  const questions = questionIds.length ? await db.select().from(schema.questions).where(inArray(schema.questions.id, questionIds)) : [];
  const qOf = new Map(questions.map((q) => [q.id, q]));
  const users = await userRefs(list.flatMap((g) => [...g.map((r) => r.reporterId), ...g.map((r) => r.contentAuthorId), ...g.map((r) => r.resolvedBy)]));
  const removed = await removedTargets(list.map((g) => g[0]));

  return list.map((g) => {
    const latest = g[0];
    const open = g.some((r) => r.status === "open");
    const status: ReportStatus = open ? "open" : latest.status;
    const reasons = new Map<string, number>();
    for (const r of g) reasons.set(r.reason, (reasons.get(r.reason) ?? 0) + 1);
    const authorId = g.find((r) => r.contentAuthorId)?.contentAuthorId ?? null;
    const snap = g.find((r) => r.snapshot)?.snapshot ?? null;
    const closed = g.find((r) => r.resolvedAt);
    const q = latest.targetType === "question" ? qOf.get(latest.targetId) : undefined;
    const user = authorId ? (users.get(authorId) ?? null) : null;
    const reporters = [...new Set(g.map((r) => r.reporterId))].slice(0, 5).map((id) => users.get(id)).filter((x): x is ModUserRef => !!x);
    return {
      key: keyOf(latest),
      targetType: latest.targetType,
      targetId: latest.targetId,
      status,
      severity: g.some((r) => r.severity === "high") ? "high" : "normal",
      count: g.length,
      reasons: [...reasons].map(([reason, n]) => ({ reason, count: n })).sort((a, b) => b.count - a.count),
      reporters,
      firstAt: g[g.length - 1].createdAt.getTime(),
      lastAt: latest.createdAt.getTime(),
      user,
      ...(q
        ? { question: { id: q.id, stem: q.stem, subjectId: q.subjectId, topic: q.topic, status: q.status, reportCount: q.reportCount, options: q.options, correctAnswer: q.correctAnswer } }
        : {}),
      ...(snap?.text !== undefined ? { text: snap.text } : {}),
      ...(snap?.lines ? { lines: snap.lines } : {}),
      href: hrefOf(latest.targetType, latest.targetId, user, snap),
      removed: removed.has(keyOf(latest)),
      action: open ? null : (closed?.action ?? null),
      resolvedBy: !open && closed?.resolvedBy ? (users.get(closed.resolvedBy) ?? null) : null,
      resolvedAt: !open && closed?.resolvedAt ? closed.resolvedAt.getTime() : null,
    };
  });
}

function hrefOf(type: ReportTargetType, id: string, user: ModUserRef | null, snap: ReportRow["snapshot"]) {
  if (type === "room") return `/rooms/${id}`;
  if (type === "room_message" && snap?.roomCode) return `/rooms/${snap.roomCode}`;
  if ((type === "post" || type === "comment") && snap?.communitySlug) return `/c/${snap.communitySlug}`;
  if (user) return `/profile/${user.username}`;
  return undefined;
}

/** Keys of targets whose content is already gone. */
async function removedTargets(reps: ReportRow[]) {
  const out = new Set<string>();
  const ids = (t: ReportTargetType) => reps.filter((r) => r.targetType === t).map((r) => r.targetId);
  const q = ids("question");
  if (q.length) for (const r of await db.select({ id: schema.questions.id, status: schema.questions.status }).from(schema.questions).where(inArray(schema.questions.id, q))) {
    if (r.status === "archived" || r.status === "rejected") out.add(`question:${r.id}`);
  }
  const posts = ids("post");
  if (posts.length) for (const r of await db.select({ id: schema.communityPosts.id, removedAt: schema.communityPosts.removedAt }).from(schema.communityPosts).where(inArray(schema.communityPosts.id, posts))) {
    if (r.removedAt) out.add(`post:${r.id}`);
  }
  const comments = ids("comment");
  if (comments.length) for (const r of await db.select({ id: schema.communityComments.id, removedAt: schema.communityComments.removedAt }).from(schema.communityComments).where(inArray(schema.communityComments.id, comments))) {
    if (r.removedAt) out.add(`comment:${r.id}`);
  }
  const msgs = ids("message");
  if (msgs.length) for (const r of await db.select({ id: schema.messages.id, text: schema.messages.text }).from(schema.messages).where(inArray(schema.messages.id, msgs))) {
    if (r.text === REMOVED_MESSAGE) out.add(`message:${r.id}`);
  }
  const roomMsgs = ids("room_message");
  if (roomMsgs.length) for (const r of await db.select({ id: schema.roomMessages.id, text: schema.roomMessages.text }).from(schema.roomMessages).where(inArray(schema.roomMessages.id, roomMsgs))) {
    if (r.text === REMOVED_MESSAGE) out.add(`room_message:${r.id}`);
  }
  const rooms = ids("room");
  if (rooms.length) for (const r of await db.select({ code: schema.rooms.code, closedAt: schema.rooms.closedAt }).from(schema.rooms).where(inArray(schema.rooms.code, rooms))) {
    if (r.closedAt) out.add(`room:${r.code}`);
  }
  return out;
}

// ---------------------------------------------------------------- report actions

/** Removes the reported content. User reports can't be "removed" (400 `not_removable`). */
async function removeContent(actorId: string, type: ReportTargetType, id: string) {
  const now = new Date();
  switch (type) {
    case "question":
      await db.update(schema.questions).set({ status: "archived" }).where(eq(schema.questions.id, id));
      return;
    case "post":
      await db.update(schema.communityPosts).set({ removedAt: now, removedBy: actorId }).where(and(eq(schema.communityPosts.id, id), isNull(schema.communityPosts.removedAt)));
      return;
    case "comment":
      await db.update(schema.communityComments).set({ removedAt: now }).where(and(eq(schema.communityComments.id, id), isNull(schema.communityComments.removedAt)));
      return;
    case "message":
      await db.update(schema.messages).set({ text: REMOVED_MESSAGE, challenge: null }).where(eq(schema.messages.id, id));
      return;
    case "room_message":
      await db.update(schema.roomMessages).set({ text: REMOVED_MESSAGE }).where(eq(schema.roomMessages.id, id));
      return;
    case "room": {
      // Same as the host closing it: everyone leaves, the LiveKit room is deleted, members get room.updated.
      const room = await db.query.rooms.findFirst({ where: eq(schema.rooms.code, id) });
      if (room) await closeRoom(room, room.hostId);
      return;
    }
    case "user":
      fail(400, "not_removable");
  }
}

/**
 * Closes every open report on a target: dismiss (rejected; a question's report counter is reset so it returns to
 * duels), remove (content removed), warn / ban the reported user or content author (optionally removing the content).
 */
export async function actOnReports(
  actorId: string,
  p: { targetType: ReportTargetType; targetId: string; action: ModReportAction; days?: number | null; note?: string; removeContent?: boolean },
) {
  const open = await db.select().from(R).where(and(eq(R.targetType, p.targetType), eq(R.targetId, p.targetId), eq(R.status, "open"))).orderBy(desc(R.createdAt));
  if (!open.length) fail(409, "no_open_reports");
  const authorId = open.find((r) => r.contentAuthorId)?.contentAuthorId ?? null;
  const note = p.note?.trim() || open[0].reason;

  if (p.action === "dismiss") {
    if (p.targetType === "question") await db.update(schema.questions).set({ reportCount: 0 }).where(eq(schema.questions.id, p.targetId));
  } else if (p.action === "remove") {
    await removeContent(actorId, p.targetType, p.targetId);
  } else {
    if (!authorId) fail(400, "no_author");
    if (p.action === "warn") await warnUser(actorId, authorId!, note, { reportKey: keyOf(p) });
    else await banUser(actorId, authorId!, p.days ?? null, note, { reportKey: keyOf(p) });
    if (p.removeContent && p.targetType !== "user") await removeContent(actorId, p.targetType, p.targetId);
  }
  const status = p.action === "dismiss" ? "rejected" : "resolved";
  await db
    .update(R)
    .set({ status, resolvedBy: actorId, resolvedAt: new Date(), action: p.action })
    .where(and(eq(R.targetType, p.targetType), eq(R.targetId, p.targetId), eq(R.status, "open")));
  await audit(actorId, `report.${p.action}`, p.targetType, p.targetId, authorId, {
    reports: open.length,
    note: p.note ?? null,
    ...(p.action === "ban" ? { days: p.days ?? null } : {}),
    ...(p.removeContent ? { removeContent: true } : {}),
  });
  return { closed: open.length, status };
}

// ---------------------------------------------------------------- sanctions

async function mustTarget(actorId: string, userId: string) {
  const u = await db.query.users.findFirst({ where: eq(U.id, userId) });
  if (!u || u.role === "bot") fail(404, "user_not_found");
  if (u!.id === actorId) fail(400, "own");
  const actor = await db.query.users.findFirst({ where: eq(U.id, actorId) });
  // Moderators can't act on staff; admins can act on moderators but not on other admins.
  if (u!.role === "admin" || (u!.role === "moderator" && actor?.role !== "admin")) fail(403, "forbidden");
  return u!;
}

export async function warnUser(actorId: string, userId: string, reason: string, details: Record<string, unknown> = {}) {
  const u = await mustTarget(actorId, userId);
  const [row] = await db.insert(S).values({ userId: u.id, kind: "warn", reason, createdBy: actorId }).returning();
  await notify({
    userId: u.id,
    kind: "moderation",
    text: `Moderator ogohlantirishi: ${reason}. Qoidalar qayta buzilsa, hisob bloklanadi.`,
    href: "/notifications",
  }).catch(() => {});
  await audit(actorId, "user.warn", "user", u.id, u.id, { reason, ...details });
  return row;
}

/** Bans for `days` (null = permanent). Replaces an earlier active ban, drops the user's sockets at once. */
export async function banUser(actorId: string, userId: string, days: number | null, reason: string, details: Record<string, unknown> = {}) {
  const u = await mustTarget(actorId, userId);
  const now = new Date();
  const until = days ? new Date(now.getTime() + days * DAY_MS) : null;
  const row = await db.transaction(async (tx) => {
    await tx.update(S).set({ liftedAt: now, liftedBy: actorId }).where(and(eq(S.userId, u.id), activeBanWhere()));
    const [r] = await tx.insert(S).values({ userId: u.id, kind: "ban", reason, until, createdBy: actorId }).returning();
    return r;
  });
  setBan(u.id, { until: until ? until.getTime() : null, reason });
  disconnectUser(u.id);
  await audit(actorId, "user.ban", "user", u.id, u.id, { reason, days, ...details });
  return row;
}

export async function unbanUser(actorId: string, userId: string) {
  const u = await db.query.users.findFirst({ where: eq(U.id, userId) });
  if (!u) fail(404, "user_not_found");
  const lifted = await db.update(S).set({ liftedAt: new Date(), liftedBy: actorId }).where(and(eq(S.userId, userId), activeBanWhere())).returning();
  if (!lifted.length) fail(409, "not_banned");
  setBan(userId, null);
  await audit(actorId, "user.unban", "user", userId, userId);
}

export async function userDetail(idOrName: string): Promise<ModUserDetail> {
  const u = await findUser(idOrName);
  if (!u) fail(404, "user_not_found");
  const rows = await db.select().from(S).where(eq(S.userId, u!.id)).orderBy(desc(S.createdAt)).limit(100);
  const refs = await userRefs([u!.id, ...rows.map((r) => r.createdBy)]);
  const now = Date.now();
  const sanctions: ModSanction[] = rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    reason: r.reason,
    until: r.until?.getTime() ?? null,
    at: r.createdAt.getTime(),
    by: r.createdBy ? (refs.get(r.createdBy) ?? null) : null,
    liftedAt: r.liftedAt?.getTime() ?? null,
    active: r.kind === "ban" && !r.liftedAt && (!r.until || r.until.getTime() > now),
  }));
  const [[rep], [fl]] = await Promise.all([
    db.select({ n: count() }).from(R).where(eq(R.contentAuthorId, u!.id)),
    db.select({ n: count() }).from(DP).where(and(eq(DP.userId, u!.id), eq(DP.suspicious, true))),
  ]);
  return { user: refs.get(u!.id)!, sanctions, reports: Number(rep.n), flags: Number(fl.n) };
}

// ---------------------------------------------------------------- anti-cheat flags

const notReviewed = () =>
  notExists(
    db
      .select({ one: sql`1` })
      .from(schema.duelFlagReviews)
      .where(and(eq(schema.duelFlagReviews.duelId, DP.duelId), eq(schema.duelFlagReviews.userId, DP.userId))),
  );

const REASON_WEIGHT: Record<IntegrityReason, number> = { fast_correct: 40, accuracy_vs_rating: 35, tab_switches: 25 };

export async function listFlagged(limit: number): Promise<ModFlaggedDuel[]> {
  const rows = await db
    .select({ p: DP, d: schema.duels })
    .from(DP)
    .innerJoin(schema.duels, eq(schema.duels.id, DP.duelId))
    .where(and(eq(DP.suspicious, true), notReviewed()))
    .orderBy(desc(schema.duels.endedAt))
    .limit(limit);
  if (!rows.length) return [];
  const duelIds = rows.map((r) => r.d.id);
  const players = await db.select().from(DP).where(inArray(DP.duelId, duelIds));
  const answers = await db.select().from(schema.duelAnswers).where(inArray(schema.duelAnswers.duelId, duelIds));
  const flagCounts = await db
    .select({ userId: DP.userId, n: count() })
    .from(DP)
    .where(and(eq(DP.suspicious, true), inArray(DP.userId, rows.map((r) => r.p.userId))))
    .groupBy(DP.userId);
  const flagsOf = new Map(flagCounts.map((f) => [f.userId, Number(f.n)]));
  const refs = await userRefs(players.map((p) => p.userId));
  const out: ModFlaggedDuel[] = [];
  for (const { p, d } of rows) {
    const opp = players.find((x) => x.duelId === d.id && x.userId !== p.userId);
    const me = refs.get(p.userId);
    const them = opp ? refs.get(opp.userId) : undefined;
    if (!me || !them) continue;
    const mine = answers.filter((a) => a.duelId === d.id && a.userId === p.userId);
    const correct = mine.filter((a) => a.isCorrect);
    const otherFlags = Math.max(0, (flagsOf.get(p.userId) ?? 1) - 1);
    const risk = Math.min(
      99,
      p.suspicionReasons.reduce((s, r) => s + (REASON_WEIGHT[r] ?? 20), 0) + Math.min(15, p.tabSwitches * 2) + Math.min(20, otherFlags * 5),
    );
    out.push({
      duelId: d.id,
      user: me,
      opponent: them,
      subjectId: d.subjectId,
      mode: d.mode,
      rated: d.rated,
      outcome: p.outcome,
      at: (d.endedAt ?? d.startedAt).getTime(),
      reasons: p.suspicionReasons,
      risk,
      tabSwitches: p.tabSwitches,
      answered: mine.filter((a) => a.answer !== null).length,
      correct: correct.length,
      avgCorrectMs: correct.length ? Math.round(correct.reduce((s, a) => s + a.timeMs, 0) / correct.length) : null,
      otherFlags,
    });
  }
  return out;
}

export async function actOnFlag(actorId: string, duelId: string, userId: string, p: { action: "dismiss" | "warn" | "ban"; days?: number | null; note?: string }) {
  const row = await db.query.duelPlayers.findFirst({ where: and(eq(DP.duelId, duelId), eq(DP.userId, userId)) });
  if (!row || !row.suspicious) fail(404, "not_flagged");
  const done = await db.query.duelFlagReviews.findFirst({ where: and(eq(schema.duelFlagReviews.duelId, duelId), eq(schema.duelFlagReviews.userId, userId)) });
  if (done) fail(409, "already_reviewed");
  const reason = p.note?.trim() || "Duelda nohalol o‘yin (anti-cheat)";
  if (p.action === "warn") await warnUser(actorId, userId, reason, { duelId });
  if (p.action === "ban") await banUser(actorId, userId, p.days ?? null, reason, { duelId });
  await db.insert(schema.duelFlagReviews).values({ duelId, userId, action: p.action, reviewedBy: actorId }).onConflictDoNothing();
  await audit(actorId, `duel.${p.action}`, "duel", duelId, userId, { reasons: row!.suspicionReasons, ...(p.action === "ban" ? { days: p.days ?? null } : {}) });
}

// ---------------------------------------------------------------- pending questions

export async function listPending(limit: number): Promise<ModPendingQuestion[]> {
  const rows = await db.select().from(schema.questions).where(eq(schema.questions.status, "pending")).orderBy(desc(schema.questions.createdAt)).limit(limit);
  const refs = await userRefs(rows.map((r) => r.authorId));
  return rows.map((q) => ({
    id: q.id,
    stem: q.stem,
    subjectId: q.subjectId,
    topic: q.topic,
    source: q.source,
    author: q.authorId ? (refs.get(q.authorId) ?? null) : null,
    at: q.createdAt.getTime(),
    options: q.options,
    correctAnswer: q.correctAnswer,
    explanation: q.explanation,
    difficultyLabel: q.difficultyLabel as ModPendingQuestion["difficultyLabel"],
    origin: q.origin,
    license: q.license,
    sourceName: q.sourceName,
    sourceUrl: q.sourceUrl,
  }));
}

const LETTERS = ["a", "b", "c", "d"];

/** Approve (optionally fixing the text first) or reject a pending question; the author is notified. */
export async function decideQuestion(
  actorId: string,
  id: string,
  approve: boolean,
  opts: { note?: string; edit?: { stem?: string; options?: string[]; correct?: number; explanation?: string; topic?: string } } = {},
) {
  const e = opts.edit ?? {};
  const [row] = await db
    .update(schema.questions)
    .set({
      status: approve ? "approved" : "rejected",
      // An approved AI draft has been checked by a person now: it may enter duels like any community question.
      ...(approve ? { origin: sql`CASE WHEN ${schema.questions.origin} = 'ai' THEN 'community' ELSE ${schema.questions.origin} END` } : {}),
      reviewedBy: actorId,
      reviewedAt: new Date(),
      ...(approve && e.stem ? { stem: e.stem } : {}),
      ...(approve && e.topic ? { topic: e.topic } : {}),
      ...(approve && e.explanation ? { explanation: e.explanation } : {}),
      ...(approve && e.options ? { options: e.options.map((text, i) => ({ id: LETTERS[i], text })) } : {}),
      ...(approve && e.correct !== undefined ? { correctAnswer: [LETTERS[e.correct]] } : {}),
    })
    .where(and(eq(schema.questions.id, id), eq(schema.questions.status, "pending")))
    .returning();
  if (!row) fail(404, "not_pending");
  await audit(actorId, approve ? "question.approve" : "question.reject", "question", id, row.authorId ?? null, {
    ...(opts.note ? { note: opts.note } : {}),
    ...(Object.keys(e).length ? { edited: Object.keys(e) } : {}),
  });
  if (row.authorId) {
    const short = row.stem.length > 60 ? `${row.stem.slice(0, 57)}…` : row.stem;
    await notify({
      userId: row.authorId,
      kind: "moderation",
      text: approve ? `Savolingiz tasdiqlandi va duellarga qo‘shildi: “${short}”` : `Savolingiz rad etildi: “${short}”${opts.note ? ` — ${opts.note}` : ""}`,
      href: "/questions/new?tab=mine",
    });
  }
}

// ---------------------------------------------------------------- audit log

export async function listLog(opts: { limit: number; userId?: string }): Promise<ModLogEntry[]> {
  const L = schema.moderationLog;
  const rows = await db
    .select()
    .from(L)
    .where(opts.userId ? eq(L.userId, opts.userId) : undefined)
    .orderBy(desc(L.createdAt))
    .limit(opts.limit);
  const refs = await userRefs(rows.flatMap((r) => [r.actorId, r.userId]));
  return rows.map((r) => ({
    id: r.id,
    action: r.action,
    targetType: r.targetType,
    targetId: r.targetId,
    actor: r.actorId ? (refs.get(r.actorId) ?? null) : null,
    user: r.userId ? (refs.get(r.userId) ?? null) : null,
    details: r.details,
    at: r.createdAt.getTime(),
  }));
}

// ---------------------------------------------------------------- admin

export async function adminStats(): Promise<AdminStats> {
  const today = new Date(Date.now() - DAY_MS);
  const [[u], [d], [b], s] = await Promise.all([
    db.select({ n: count() }).from(U).where(ne(U.role, "bot")),
    db.select({ n: count() }).from(schema.duels).where(and(eq(schema.duels.status, "finished"), gte(schema.duels.startedAt, today))),
    db.select({ n: sql<number>`count(distinct ${S.userId})::int` }).from(S).where(activeBanWhere()),
    summary(),
  ]);
  return { users: Number(u.n), duelsToday: Number(d.n), openReports: s.reports, flagged: s.flagged, pending: s.pending, banned: Number(b.n) };
}

/** Humans matching `q` (username / name / region), staff first, then by XP. */
export async function adminUsers(q: string | undefined, limit: number): Promise<AdminUserRow[]> {
  const s = q?.trim();
  const rows = await db
    .select()
    .from(U)
    .where(and(ne(U.role, "bot"), s ? or(ilike(U.username, `%${s}%`), ilike(U.name, `%${s}%`), ilike(U.region, `%${s}%`)) : undefined))
    .orderBy(sql`case ${U.role} when 'admin' then 0 when 'moderator' then 1 when 'teacher' then 2 else 3 end`, desc(U.xp))
    .limit(limit);
  const warns = await warningCounts(rows.map((r) => r.id));
  return rows.map((u) => ({ ...toRef(u, warns.get(u.id) ?? 0), region: u.region, xp: u.xp, createdAt: u.createdAt.getTime() }));
}

/** Admin sets a platform role (not on themselves or bots). */
export async function setRole(actorId: string, userId: string, role: PlatformRole) {
  if (userId === actorId) fail(400, "own");
  const u = await db.query.users.findFirst({ where: eq(U.id, userId) });
  if (!u || u.role === "bot") fail(404, "user_not_found");
  await db.update(U).set({ role }).where(eq(U.id, userId));
  await audit(actorId, "role.set", "user", userId, userId, { from: u!.role, to: role });
  const warns = await warningCounts([userId]);
  return toRef({ ...u!, role }, warns.get(userId) ?? 0);
}
