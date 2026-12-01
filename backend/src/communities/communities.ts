// Communities (PRD §5.6): groups with roles, join requests, a feed (posts, comments, reactions, duel posts),
// a member leaderboard (subject rating + weekly league XP), moderation (remove, kick, ban) and group-vs-group
// challenges. REST lives in routes/communities.ts; notifications go through social/notifications.ts.
import { and, asc, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { db, schema } from "../db/index.js";
import type { DuelMode } from "../contract/domain.js";
import type {
  ChatChallenge,
  CommunityBattle,
  CommunityComment,
  CommunityInfo,
  CommunityLeaderRow,
  CommunityMember,
  CommunityMyStatus,
  CommunityPost,
  CommunityPostKind,
  CommunityPostsPage,
  CommunityReactionCode,
  CommunityRole,
  CommunityUser,
  CommunityVisibility,
} from "../contract/events.js";
import { createChallenge } from "../realtime/challenges.js";
import { weekOf } from "../leagues/week.js";
import {
  duelLabel,
  notifyCommunityAccepted,
  notifyCommunityBattle,
  notifyCommunityComment,
  notifyCommunityJoinRequest,
  notifyCommunityMention,
  notifyCommunityRole,
} from "../social/notifications.js";

const { users, communities: C, communityMembers: M, communityPosts: P, communityComments: CC, communityReactions: R, communityBattles: B } = schema;
type CommunityRow = typeof C.$inferSelect;
type MemberRow = typeof M.$inferSelect;
type PostRow = typeof P.$inferSelect;

/** Rating mode shown on community boards (same as the profile cards). */
export const BOARD_MODE = "blitz";
export const REACTIONS: CommunityReactionCode[] = ["like", "fire", "clap", "idea"];
const NO_USER = "00000000-0000-0000-0000-000000000000";

/** Thrown by the service; the router turns it into `res.status(status).json({ error: code })`. */
export class CommunityError extends Error {
  constructor(
    public status: number,
    public code: string,
  ) {
    super(code);
  }
}
const fail = (status: number, code: string): never => {
  throw new CommunityError(status, code);
};

const isAdminRole = (role?: CommunityRole | null) => role === "owner" || role === "admin";

// ---------------------------------------------------------------- helpers

/** Latin slug from a (possibly Uzbek / Cyrillic-free) name: "DTM Matematika 2027" → "dtm-matematika-2027". */
export function slugify(name: string) {
  const s = name
    .toLowerCase()
    .replace(/[ʻʼ’‘'`]/g, "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  return s || "guruh";
}

async function userRefs(ids: string[]): Promise<Map<string, CommunityUser>> {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map();
  const rows = await db
    .select({ id: users.id, username: users.username, name: users.name, avatarColor: users.avatarColor })
    .from(users)
    .where(inArray(users.id, unique));
  return new Map(rows.map((r) => [r.id, r]));
}
const ghost = (id: string): CommunityUser => ({ id, username: "deleted", name: "—", avatarColor: "#888888" });

export async function findCommunity(slug: string) {
  return db.query.communities.findFirst({ where: eq(C.slug, slug.toLowerCase()) });
}
async function mustCommunity(slug: string) {
  return (await findCommunity(slug)) ?? fail(404, "not_found");
}

async function membership(communityId: string, userId?: string): Promise<MemberRow | undefined> {
  if (!userId) return undefined;
  return db.query.communityMembers.findFirst({ where: and(eq(M.communityId, communityId), eq(M.userId, userId)) });
}

/** The viewer's membership, required to be an active member (403 `not_member`). */
async function mustMember(c: CommunityRow, userId: string) {
  const m = await membership(c.id, userId);
  if (!m || m.status !== "member") fail(403, "not_member");
  return m!;
}
async function mustAdmin(c: CommunityRow, userId: string) {
  const m = await mustMember(c, userId);
  if (!isAdminRole(m.role)) fail(403, "not_admin");
  return m;
}
/** Feed readers: anyone for open communities, members only for closed ones. */
async function mustRead(c: CommunityRow, userId?: string) {
  const m = await membership(c.id, userId);
  if (m?.status === "banned") fail(403, "banned");
  if (c.visibility === "closed" && m?.status !== "member") fail(403, "members_only");
  return m;
}

const memberRef = async (userId: string) => (await userRefs([userId])).get(userId) ?? ghost(userId);

async function activeAdmins(communityId: string) {
  const rows = await db
    .select({ userId: M.userId })
    .from(M)
    .where(and(eq(M.communityId, communityId), eq(M.status, "member"), inArray(M.role, ["owner", "admin"])));
  return rows.map((r) => r.userId);
}

// ---------------------------------------------------------------- community DTOs

export async function toInfos(rows: CommunityRow[], viewerId?: string): Promise<CommunityInfo[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const counts = await db
    .select({ id: M.communityId, members: sql<number>`count(*) filter (where ${M.status} = 'member')::int`, pending: sql<number>`count(*) filter (where ${M.status} = 'pending')::int` })
    .from(M)
    .where(inArray(M.communityId, ids))
    .groupBy(M.communityId);
  const ratings = await db.execute<{ id: string; avg: number | null }>(sql`
    select m.community_id as id, avg(r.rating)::float as avg
    from ${M} m
    join ${C} c on c.id = m.community_id
    join ${schema.ratings} r on r.user_id = m.user_id and r.subject_id = c.subject_id and r.mode = ${BOARD_MODE}
    where m.status = 'member' and m.community_id in (${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)})
    group by m.community_id`);
  const mine = viewerId ? await db.select().from(M).where(and(eq(M.userId, viewerId), inArray(M.communityId, ids))) : [];
  const owners = await userRefs(rows.map((r) => r.ownerId));
  return rows.map((r) => {
    const cnt = counts.find((x) => x.id === r.id);
    const my = mine.find((x) => x.communityId === r.id);
    const myStatus: CommunityMyStatus = my ? my.status : "none";
    const myRole = my?.status === "member" ? my.role : null;
    return {
      id: r.id,
      slug: r.slug,
      name: r.name,
      description: r.description,
      subjectId: r.subjectId,
      region: r.region,
      visibility: r.visibility,
      memberCount: cnt?.members ?? 0,
      rating: Math.round(ratings.rows.find((x) => x.id === r.id)?.avg ?? 0),
      owner: owners.get(r.ownerId) ?? ghost(r.ownerId),
      myStatus,
      myRole,
      pendingCount: isAdminRole(myRole) ? (cnt?.pending ?? 0) : 0,
      createdAt: r.createdAt.getTime(),
    };
  });
}

export async function communityInfo(slug: string, viewerId?: string) {
  const c = await mustCommunity(slug);
  return (await toInfos([c], viewerId))[0];
}

/** All communities (largest first) or the ones I belong to (incl. pending requests). Filters: text, subject, member (username). */
export async function listCommunities(viewerId: string | undefined, opts: { scope: "all" | "mine"; q?: string; subject?: string; member?: string; limit: number }) {
  const conds = [];
  if (opts.member) {
    conds.push(sql`exists (select 1 from ${M} m join ${users} u on u.id = m.user_id where m.community_id = ${C.id} and u.username = ${opts.member.toLowerCase()} and m.status = 'member')`);
  }
  if (opts.subject) conds.push(eq(C.subjectId, opts.subject));
  if (opts.q) {
    const like = `%${opts.q.toLowerCase().replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
    conds.push(sql`(lower(${C.name}) like ${like} or lower(${C.description}) like ${like} or lower(coalesce(${C.region}, '')) like ${like})`);
  }
  if (opts.scope === "mine") {
    if (!viewerId) return [];
    conds.push(sql`exists (select 1 from ${M} m where m.community_id = ${C.id} and m.user_id = ${viewerId} and m.status in ('member', 'pending'))`);
  }
  const rows = await db
    .select()
    .from(C)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(sql`(select count(*) from ${M} m where m.community_id = ${C.id} and m.status = 'member')`), asc(C.createdAt))
    .limit(opts.limit);
  return toInfos(rows, viewerId);
}

const MAX_OWNED = 10;

export async function createCommunity(ownerId: string, input: { name: string; description?: string; subjectId: string; region?: string; visibility?: CommunityVisibility }) {
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(C).where(eq(C.ownerId, ownerId));
  if (n >= MAX_OWNED) fail(429, "too_many_communities");
  const base = slugify(input.name);
  for (let i = 0; i < 20; i++) {
    const slug = i === 0 ? base : `${base}-${i + 1}`;
    const row = await db.transaction(async (tx) => {
      const [c] = await tx
        .insert(C)
        .values({ slug, name: input.name, description: input.description ?? "", subjectId: input.subjectId, region: input.region || null, visibility: input.visibility ?? "open", ownerId })
        .onConflictDoNothing()
        .returning();
      if (c) await tx.insert(M).values({ communityId: c.id, userId: ownerId, role: "owner", status: "member" });
      return c;
    });
    if (row) return (await toInfos([row], ownerId))[0];
  }
  return fail(409, "slug_taken");
}

export async function updateCommunity(slug: string, userId: string, patch: { name?: string; description?: string; region?: string | null; visibility?: CommunityVisibility }) {
  const c = await mustCommunity(slug);
  await mustAdmin(c, userId);
  const set: Partial<CommunityRow> = {};
  if (patch.name !== undefined) set.name = patch.name;
  if (patch.description !== undefined) set.description = patch.description;
  if (patch.region !== undefined) set.region = patch.region || null;
  if (patch.visibility !== undefined) set.visibility = patch.visibility;
  if (Object.keys(set).length) await db.update(C).set(set).where(eq(C.id, c.id));
  // Opening a closed community admits everyone who was waiting.
  if (patch.visibility === "open" && c.visibility === "closed") {
    await db.update(M).set({ status: "member", createdAt: new Date() }).where(and(eq(M.communityId, c.id), eq(M.status, "pending")));
  }
  return communityInfo(c.slug, userId);
}

export async function deleteCommunity(slug: string, userId: string) {
  const c = await mustCommunity(slug);
  if (c.ownerId !== userId) fail(403, "not_owner");
  await db.delete(C).where(eq(C.id, c.id));
}

// ---------------------------------------------------------------- membership

/** Open: become a member. Closed: a pending request (admins notified). Re-joining is idempotent. */
export async function joinCommunity(slug: string, user: { id: string; username: string }) {
  const c = await mustCommunity(slug);
  const m = await membership(c.id, user.id);
  if (m?.status === "banned") fail(403, "banned");
  if (m) return communityInfo(c.slug, user.id);
  const status = c.visibility === "open" ? "member" : "pending";
  const [row] = await db.insert(M).values({ communityId: c.id, userId: user.id, status }).onConflictDoNothing().returning();
  if (row && status === "pending") {
    for (const admin of await activeAdmins(c.id)) await notifyCommunityJoinRequest(admin, user, c);
  }
  return communityInfo(c.slug, user.id);
}

/** Leave (or cancel my request). The owner can't leave: transfer ownership or delete the community. */
export async function leaveCommunity(slug: string, userId: string) {
  const c = await mustCommunity(slug);
  const m = await membership(c.id, userId);
  if (!m || m.status === "banned") fail(404, "not_member");
  if (m!.role === "owner") fail(409, "owner_cannot_leave");
  await db.delete(M).where(and(eq(M.communityId, c.id), eq(M.userId, userId)));
  return communityInfo(c.slug, userId);
}

async function targetOf(c: CommunityRow, target: string) {
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const u = await db.query.users.findFirst({ where: UUID_RE.test(target) ? eq(users.id, target) : eq(users.username, target.toLowerCase()) });
  if (!u) fail(404, "user_not_found");
  return { user: u!, member: await membership(c.id, u!.id) };
}

/** Admin: accept or decline a join request. */
export async function decideRequest(slug: string, admin: { id: string; username: string }, target: string, accept: boolean) {
  const c = await mustCommunity(slug);
  await mustAdmin(c, admin.id);
  const t = await targetOf(c, target);
  if (t.member?.status !== "pending") fail(404, "no_request");
  if (accept) {
    await db.update(M).set({ status: "member", createdAt: new Date() }).where(and(eq(M.communityId, c.id), eq(M.userId, t.user.id), eq(M.status, "pending")));
    await notifyCommunityAccepted(t.user.id, admin, c);
  } else {
    await db.delete(M).where(and(eq(M.communityId, c.id), eq(M.userId, t.user.id), eq(M.status, "pending")));
  }
  return { ok: true };
}

/** Admins can act on members; only the owner can act on admins; nobody on the owner. */
function canModerate(actor: MemberRow, target?: MemberRow) {
  if (!target) return true;
  if (target.role === "owner") return false;
  if (target.role === "admin") return actor.role === "owner";
  return isAdminRole(actor.role);
}

export async function kickMember(slug: string, actorId: string, target: string) {
  const c = await mustCommunity(slug);
  const actor = await mustAdmin(c, actorId);
  const t = await targetOf(c, target);
  if (t.member?.status !== "member") fail(404, "not_member");
  if (t.user.id === actorId || !canModerate(actor, t.member)) fail(403, "forbidden");
  await db.delete(M).where(and(eq(M.communityId, c.id), eq(M.userId, t.user.id)));
  return { ok: true };
}

/** Ban: removes the member (or a request, or a non-member) and blocks re-joining. */
export async function banMember(slug: string, actorId: string, target: string) {
  const c = await mustCommunity(slug);
  const actor = await mustAdmin(c, actorId);
  const t = await targetOf(c, target);
  if (t.user.id === actorId || !canModerate(actor, t.member)) fail(403, "forbidden");
  await db
    .insert(M)
    .values({ communityId: c.id, userId: t.user.id, role: "member", status: "banned" })
    .onConflictDoUpdate({ target: [M.communityId, M.userId], set: { role: "member", status: "banned", createdAt: new Date() } });
  return { ok: true };
}

export async function unbanMember(slug: string, actorId: string, target: string) {
  const c = await mustCommunity(slug);
  await mustAdmin(c, actorId);
  const t = await targetOf(c, target);
  if (t.member?.status !== "banned") fail(404, "not_banned");
  await db.delete(M).where(and(eq(M.communityId, c.id), eq(M.userId, t.user.id), eq(M.status, "banned")));
  return { ok: true };
}

/** Owner only: promote a member to admin or demote an admin. */
export async function setRole(slug: string, owner: { id: string; username: string }, target: string, role: "admin" | "member") {
  const c = await mustCommunity(slug);
  const actor = await mustMember(c, owner.id);
  if (actor.role !== "owner") fail(403, "not_owner");
  const t = await targetOf(c, target);
  if (t.member?.status !== "member" || t.member.role === "owner") fail(404, "not_member");
  if (t.member!.role !== role) {
    await db.update(M).set({ role }).where(and(eq(M.communityId, c.id), eq(M.userId, t.user.id)));
    await notifyCommunityRole(t.user.id, owner, c, role);
  }
  return { ok: true };
}

/** Members (anyone who can read). Pending requests and bans: admins only. */
export async function listMembers(slug: string, viewerId: string | undefined, status: "member" | "pending" | "banned"): Promise<CommunityMember[]> {
  const c = await mustCommunity(slug);
  if (status === "member") await mustRead(c, viewerId);
  else if (!viewerId) fail(401, "unauthorized");
  else await mustAdmin(c, viewerId);
  const rows = await db
    .select()
    .from(M)
    .where(and(eq(M.communityId, c.id), eq(M.status, status)))
    .orderBy(sql`case ${M.role} when 'owner' then 0 when 'admin' then 1 else 2 end`, asc(M.createdAt))
    .limit(500);
  const refs = await userRefs(rows.map((r) => r.userId));
  return rows.map((r) => ({ user: refs.get(r.userId) ?? ghost(r.userId), role: r.role, status: r.status, since: r.createdAt.getTime() }));
}

/** Member leaderboard: blitz rating in the community's subject, or XP of the current league week. */
export async function leaderboard(slug: string, viewerId: string | undefined, sort: "rating" | "weekly"): Promise<CommunityLeaderRow[]> {
  const c = await mustCommunity(slug);
  await mustRead(c, viewerId);
  const week = weekOf(new Date()).key;
  const r = await db.execute<{ user_id: string; role: CommunityRole; rating: number | null; games: number | null; xp: number | null }>(sql`
    select m.user_id, m.role, r.rating::float as rating, r.games, lm.xp
    from ${M} m
    left join ${schema.ratings} r on r.user_id = m.user_id and r.subject_id = ${c.subjectId} and r.mode = ${BOARD_MODE}
    left join ${schema.leagueMembers} lm on lm.user_id = m.user_id and lm.week = ${week}
    where m.community_id = ${c.id} and m.status = 'member'`);
  const refs = await userRefs(r.rows.map((x) => x.user_id));
  const rows = r.rows.map((x) => ({
    user: refs.get(x.user_id) ?? ghost(x.user_id),
    role: x.role,
    rating: Math.round(x.rating ?? 1200),
    games: x.games ?? 0,
    weeklyXp: x.xp ?? 0,
    isMe: x.user_id === viewerId,
  }));
  rows.sort((a, b) => (sort === "rating" ? b.rating - a.rating || b.weeklyXp - a.weeklyXp : b.weeklyXp - a.weeklyXp || b.rating - a.rating));
  return rows.map((row, i) => ({ rank: i + 1, ...row }));
}

// ---------------------------------------------------------------- feed

/** @usernames in a text (lowercased, unique). */
export function mentionsIn(text: string) {
  return [...new Set([...text.matchAll(/(?:^|[^a-z0-9_.])@([a-z0-9_.]{3,20})/gi)].map((m) => m[1].toLowerCase().replace(/\.+$/, "")))];
}

/** Notifies mentioned members (not the author, at most 10 per text). */
async function notifyMentions(c: CommunityRow, author: { id: string; username: string }, text: string, where: "post" | "comment", skip: string[] = []) {
  const names = mentionsIn(text).slice(0, 10);
  if (!names.length) return;
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .innerJoin(M, and(eq(M.userId, users.id), eq(M.communityId, c.id), eq(M.status, "member")))
    .where(and(inArray(users.username, names), ne(users.id, author.id)));
  for (const r of rows) if (!skip.includes(r.id)) await notifyCommunityMention(r.id, author, c, where);
}

async function toPosts(rows: PostRow[], viewer?: MemberRow, viewerId?: string): Promise<CommunityPost[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const refs = await userRefs(rows.map((r) => r.authorId));
  const reacts = await db
    .select({ postId: R.postId, code: R.code, n: sql<number>`count(*)::int`, mine: sql<boolean>`bool_or(${R.userId} = ${viewerId ?? NO_USER}::uuid)` })
    .from(R)
    .where(inArray(R.postId, ids))
    .groupBy(R.postId, R.code);
  const comments = await db
    .select({ postId: CC.postId, n: sql<number>`count(*)::int` })
    .from(CC)
    .where(and(inArray(CC.postId, ids), isNull(CC.removedAt)))
    .groupBy(CC.postId);
  const admin = viewer?.status === "member" && isAdminRole(viewer.role);
  return rows.map((r) => {
    const mine = reacts.filter((x) => x.postId === r.id);
    const reactions = Object.fromEntries(REACTIONS.map((code) => [code, mine.find((x) => x.code === code)?.n ?? 0])) as Record<CommunityReactionCode, number>;
    return {
      id: r.id,
      communityId: r.communityId,
      author: refs.get(r.authorId) ?? ghost(r.authorId),
      kind: r.kind,
      text: r.text,
      ...(r.challenge ? { challenge: r.challenge } : {}),
      reactions,
      myReactions: mine.filter((x) => x.mine).map((x) => x.code),
      commentCount: comments.find((x) => x.postId === r.id)?.n ?? 0,
      canDelete: !!viewerId && (r.authorId === viewerId || admin),
      at: r.createdAt.getTime(),
    };
  });
}

/** Feed page, newest first. `before` = post id cursor. */
export async function listPosts(slug: string, viewerId: string | undefined, opts: { limit: number; before?: string }): Promise<CommunityPostsPage> {
  const c = await mustCommunity(slug);
  const viewer = await mustRead(c, viewerId);
  const conds = [eq(P.communityId, c.id), isNull(P.removedAt)];
  if (opts.before) {
    conds.push(sql`(${P.createdAt}, ${P.id}) < (select p2.created_at, p2.id from ${P} p2 where p2.id = ${opts.before} and p2.community_id = ${c.id})`);
  }
  const rows = await db
    .select()
    .from(P)
    .where(and(...conds))
    .orderBy(desc(P.createdAt), desc(P.id))
    .limit(opts.limit + 1);
  return { items: await toPosts(rows.slice(0, opts.limit), viewer, viewerId), hasMore: rows.length > opts.limit };
}

// Posting limit: 20 posts/comments per minute per user (in memory, single instance).
const recent = new Map<string, number[]>();
function tooFast(userId: string) {
  const now = Date.now();
  const list = (recent.get(userId) ?? []).filter((t) => now - t < 60_000);
  if (list.length >= 20) return true;
  list.push(now);
  recent.set(userId, list);
  return false;
}

export async function createPost(slug: string, user: { id: string; username: string }, input: { text: string; kind: "post" | "announcement" }) {
  const c = await mustCommunity(slug);
  const m = await mustMember(c, user.id);
  if (input.kind === "announcement" && !isAdminRole(m.role)) fail(403, "not_admin");
  if (tooFast(user.id)) fail(429, "too_many_requests");
  const [row] = await db.insert(P).values({ communityId: c.id, authorId: user.id, kind: input.kind, text: input.text }).returning();
  await notifyMentions(c, user, input.text, "post");
  return (await toPosts([row], m, user.id))[0];
}

/** A `/d/:code` duel challenge posted to the feed: any member opens the link to play the author. */
export async function createDuelPost(slug: string, user: { id: string; username: string }, input: { subjectId?: string; mode: DuelMode; rated: boolean; text?: string }) {
  const c = await mustCommunity(slug);
  const m = await mustMember(c, user.id);
  if (tooFast(user.id)) fail(429, "too_many_requests");
  const subjectId = input.subjectId ?? c.subjectId;
  const ch = await createChallenge(user.id, subjectId, input.mode, input.rated);
  const challenge: ChatChallenge = { code: ch.code, subjectId: ch.subjectId, mode: ch.mode as DuelMode, rated: ch.rated, expiresAt: ch.expiresAt.getTime() };
  const text = input.text?.trim() || `Kim duelga chiqadi? ${duelLabel(subjectId, input.mode)}`;
  const [row] = await db.insert(P).values({ communityId: c.id, authorId: user.id, kind: "duel" as CommunityPostKind, text, challenge }).returning();
  return (await toPosts([row], m, user.id))[0];
}

async function postIn(c: CommunityRow, postId: string) {
  const UUID_RE = /^[0-9a-f-]{36}$/i;
  if (!UUID_RE.test(postId)) fail(404, "post_not_found");
  const p = await db.query.communityPosts.findFirst({ where: and(eq(P.id, postId), eq(P.communityId, c.id), isNull(P.removedAt)) });
  return p ?? fail(404, "post_not_found");
}

/** Author or admin. Soft delete (the row stays for moderation history). */
export async function removePost(slug: string, userId: string, postId: string) {
  const c = await mustCommunity(slug);
  const m = await mustMember(c, userId);
  const p = await postIn(c, postId);
  if (p.authorId !== userId && !isAdminRole(m.role)) fail(403, "forbidden");
  await db.update(P).set({ removedAt: new Date(), removedBy: userId }).where(eq(P.id, p.id));
  return { ok: true };
}

/** Toggles one reaction of mine on a post → the updated post. */
export async function toggleReaction(slug: string, userId: string, postId: string, code: CommunityReactionCode) {
  const c = await mustCommunity(slug);
  const m = await mustMember(c, userId);
  const p = await postIn(c, postId);
  const deleted = await db.delete(R).where(and(eq(R.postId, p.id), eq(R.userId, userId), eq(R.code, code))).returning();
  if (!deleted.length) await db.insert(R).values({ postId: p.id, userId, code }).onConflictDoNothing();
  return (await toPosts([p], m, userId))[0];
}

export async function listComments(slug: string, viewerId: string | undefined, postId: string): Promise<CommunityComment[]> {
  const c = await mustCommunity(slug);
  const viewer = await mustRead(c, viewerId);
  const p = await postIn(c, postId);
  const rows = await db
    .select()
    .from(CC)
    .where(and(eq(CC.postId, p.id), isNull(CC.removedAt)))
    .orderBy(asc(CC.createdAt))
    .limit(200);
  const refs = await userRefs(rows.map((r) => r.authorId));
  const admin = viewer?.status === "member" && isAdminRole(viewer.role);
  return rows.map((r) => ({
    id: r.id,
    postId: r.postId,
    author: refs.get(r.authorId) ?? ghost(r.authorId),
    text: r.text,
    canDelete: !!viewerId && (r.authorId === viewerId || admin),
    at: r.createdAt.getTime(),
  }));
}

export async function addComment(slug: string, user: { id: string; username: string }, postId: string, text: string): Promise<CommunityComment> {
  const c = await mustCommunity(slug);
  await mustMember(c, user.id);
  const p = await postIn(c, postId);
  if (tooFast(user.id)) fail(429, "too_many_requests");
  const [row] = await db.insert(CC).values({ postId: p.id, authorId: user.id, text }).returning();
  const notified: string[] = [];
  if (p.authorId !== user.id) {
    // The post author hears about the comment (once, even if also mentioned).
    const author = await membership(c.id, p.authorId);
    if (author?.status === "member") {
      await notifyCommunityComment(p.authorId, user, c);
      notified.push(p.authorId);
    }
  }
  await notifyMentions(c, user, text, "comment", notified);
  return { id: row.id, postId: row.postId, author: await memberRef(user.id), text: row.text, canDelete: true, at: row.createdAt.getTime() };
}

export async function removeComment(slug: string, userId: string, postId: string, commentId: string) {
  const c = await mustCommunity(slug);
  const m = await mustMember(c, userId);
  const p = await postIn(c, postId);
  const cm = /^[0-9a-f-]{36}$/i.test(commentId) ? await db.query.communityComments.findFirst({ where: and(eq(CC.id, commentId), eq(CC.postId, p.id), isNull(CC.removedAt)) }) : undefined;
  if (!cm) fail(404, "comment_not_found");
  if (cm!.authorId !== userId && !isAdminRole(m.role)) fail(403, "forbidden");
  await db.update(CC).set({ removedAt: new Date() }).where(eq(CC.id, cm!.id));
  return { ok: true };
}

// ---------------------------------------------------------------- group vs group (5×5)

async function battleDtos(rows: (typeof B.$inferSelect)[], viewFrom: string): Promise<CommunityBattle[]> {
  const ids = [...new Set(rows.flatMap((r) => [r.fromId, r.toId]))];
  const cs = ids.length ? await db.select({ id: C.id, slug: C.slug, name: C.name }).from(C).where(inArray(C.id, ids)) : [];
  const ref = (id: string) => {
    const c = cs.find((x) => x.id === id);
    return { slug: c?.slug ?? "", name: c?.name ?? "—" };
  };
  return rows.map((r) => ({ id: r.id, from: ref(r.fromId), to: ref(r.toId), subjectId: r.subjectId, status: r.status, incoming: r.toId === viewFrom, createdAt: r.createdAt.getTime() }));
}

/** Members see their community's challenges (sent and received), newest first. */
export async function listBattles(slug: string, viewerId: string | undefined) {
  const c = await mustCommunity(slug);
  await mustRead(c, viewerId);
  const rows = await db
    .select()
    .from(B)
    .where(sql`${B.fromId} = ${c.id} or ${B.toId} = ${c.id}`)
    .orderBy(desc(B.createdAt))
    .limit(30);
  return battleDtos(rows, c.id);
}

/** Admin of `slug` challenges another community; the rival's admins are notified. One pending challenge per pair. */
export async function createBattle(slug: string, user: { id: string; username: string }, rivalSlug: string, subjectId?: string) {
  const c = await mustCommunity(slug);
  await mustAdmin(c, user.id);
  const rival = await findCommunity(rivalSlug);
  if (!rival) fail(404, "rival_not_found");
  if (rival!.id === c.id) fail(400, "own");
  const open = await db.query.communityBattles.findFirst({
    where: and(eq(B.status, "pending"), sql`((${B.fromId} = ${c.id} and ${B.toId} = ${rival!.id}) or (${B.fromId} = ${rival!.id} and ${B.toId} = ${c.id}))`),
  });
  if (open) fail(409, "already_pending");
  const [row] = await db.insert(B).values({ fromId: c.id, toId: rival!.id, subjectId: subjectId ?? c.subjectId, createdBy: user.id }).returning();
  for (const admin of await activeAdmins(rival!.id)) await notifyCommunityBattle(admin, user, c, rival!, "sent");
  return (await battleDtos([row], c.id))[0];
}

/** Admin of the challenged community accepts / declines; admin of the challenger can cancel. */
export async function decideBattle(slug: string, user: { id: string; username: string }, battleId: string, action: "accept" | "decline" | "cancel") {
  const c = await mustCommunity(slug);
  await mustAdmin(c, user.id);
  const b = /^[0-9a-f-]{36}$/i.test(battleId) ? await db.query.communityBattles.findFirst({ where: eq(B.id, battleId) }) : undefined;
  if (!b || (b.fromId !== c.id && b.toId !== c.id)) fail(404, "battle_not_found");
  if (action === "cancel" ? b!.fromId !== c.id : b!.toId !== c.id) fail(403, "forbidden");
  const status = action === "accept" ? "accepted" : action === "decline" ? "declined" : "cancelled";
  const [row] = await db
    .update(B)
    .set({ status, decidedBy: user.id, decidedAt: new Date() })
    .where(and(eq(B.id, b!.id), eq(B.status, "pending")))
    .returning();
  if (!row) fail(409, "not_pending");
  if (action !== "cancel") {
    const from = (await db.query.communities.findFirst({ where: eq(C.id, row.fromId) }))!;
    for (const admin of await activeAdmins(from.id)) await notifyCommunityBattle(admin, user, from, c, action === "accept" ? "accepted" : "declined");
    if (action === "accept") {
      // Both feeds get an announcement so members know the match is on.
      const text = `5×5 bellashuv: «${from.name}» vs «${c.name}» (${duelLabel(row.subjectId, "blitz")}). Ishtirok etish uchun adminlarga yozing!`;
      await db.insert(P).values([
        { communityId: from.id, authorId: user.id, kind: "announcement", text },
        { communityId: c.id, authorId: user.id, kind: "announcement", text },
      ]);
    }
  }
  return (await battleDtos([row], c.id))[0];
}
