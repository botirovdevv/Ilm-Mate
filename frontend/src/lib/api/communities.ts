"use client";

/**
 * Communities (PRD §5.6): list / join / leave / create, feed (posts, comments, reactions, duel posts), member
 * leaderboard, moderation and group-vs-group challenges. Real mode → ./communities-server.ts (REST); mock mode →
 * the local mock DB below. The choice is fixed at module load (hook order never changes); `lib/api/index.ts`
 * re-exports everything, so screens import from `@/lib/api`.
 */
import { useMemo } from "react";
import { USE_BACKEND } from "@/lib/backend";
import { useDb, type MockCommunityPost } from "@/mocks/db/store";
import { ME_ID, USERS, userById } from "@/mocks/db/users";
import { SUBJECT_TREE } from "@/mocks/db/content";
import type { Community } from "@/mocks/db/world";
import type {
  ChatChallenge,
  CommunityBattle,
  CommunityComment,
  CommunityCreatePayload,
  CommunityLeaderRow,
  CommunityMember,
  CommunityPost,
  CommunityReactionCode,
  CommunityRole,
  CommunityUser,
  CommunityVisibility,
} from "@/lib/types/events";
import type { DuelMode } from "@/lib/types/domain";
import * as S from "./communities-server";
import type { CommunityFeed, CommunityView } from "./communities-types";

export type { CommunityView, CommunityFeed };
export type { CommunityBattle, CommunityComment, CommunityLeaderRow, CommunityMember, CommunityPost, CommunityReactionCode, CommunityRole };
export const COMMUNITY_REACTIONS: { code: CommunityReactionCode; emoji: string; label: string }[] = [
  { code: "like", emoji: "👍", label: "Yoqdi" },
  { code: "fire", emoji: "🔥", label: "Zo‘r" },
  { code: "clap", emoji: "👏", label: "Qarsak" },
  { code: "idea", emoji: "💡", label: "Foydali" },
];
export const communityErrorText = S.communityErrorText;

const db = () => useDb.getState();
const uid = () => Math.random().toString(36).slice(2, 9);
const isAdmin = (role: CommunityRole | null | undefined) => role === "owner" || role === "admin";

// ---------------------------------------------------------------- mock helpers
const me = () => USERS[0];
function userRef(id: string): CommunityUser {
  const u = id === ME_ID ? me() : userById(id);
  return u ? { id: u.id, username: u.username, name: u.name, avatarColor: u.avatarColor } : { id, username: "deleted", name: "—", avatarColor: "#888888" };
}
function mockRole(c: Community, userId: string, mod: Record<string, { admins: string[] }>): CommunityRole {
  if (c.ownerId === userId) return "owner";
  return mod[c.slug]?.admins.includes(userId) ? "admin" : "member";
}
/** Member ids including me when I joined (seed lists may already include me). */
function mockMemberIds(c: Community, joined: string[]) {
  const others = c.memberIds.filter((id) => id !== ME_ID);
  return joined.includes(c.slug) ? [ME_ID, ...others] : others;
}
function mockView(c: Community, s: Pick<ReturnType<typeof db>, "joinedCommunities" | "communityRequests" | "communityMod">): CommunityView {
  const member = s.joinedCommunities.includes(c.slug);
  const banned = s.communityMod[c.slug]?.banned.includes(ME_ID);
  return {
    id: c.slug,
    slug: c.slug,
    name: c.name,
    description: c.description,
    subjectId: c.subjectId,
    region: c.region ?? null,
    visibility: c.visibility,
    memberCount: mockMemberIds(c, s.joinedCommunities).length,
    rating: c.rating,
    owner: userRef(c.ownerId),
    myStatus: banned ? "banned" : member ? "member" : s.communityRequests.includes(c.slug) ? "pending" : "none",
    myRole: member ? mockRole(c, ME_ID, s.communityMod) : null,
    pendingCount: 0,
    createdAt: 0,
    events: c.events,
  };
}
const findMock = (slug: string) => db().communities.find((c) => c.slug === slug);

// ---------------------------------------------------------------- list / one
export const useCommunities: () => { list: CommunityView[]; loaded: boolean } = USE_BACKEND ? S.useCommunitiesServer : useCommunitiesMock;
function useCommunitiesMock() {
  const communities = useDb((s) => s.communities);
  const joinedCommunities = useDb((s) => s.joinedCommunities);
  const communityRequests = useDb((s) => s.communityRequests);
  const communityMod = useDb((s) => s.communityMod);
  const list = useMemo(
    () => communities.map((c) => mockView(c, { joinedCommunities, communityRequests, communityMod })),
    [communities, joinedCommunities, communityRequests, communityMod],
  );
  return { list, loaded: true };
}

export const useCommunity: (slug: string) => { community: CommunityView | undefined; loaded: boolean } = USE_BACKEND ? S.useCommunityServer : useCommunityMock;
function useCommunityMock(slug: string) {
  const { list } = useCommunitiesMock();
  return { community: list.find((c) => c.slug === slug), loaded: true };
}

/** Communities a user (by username) is a member of. */
export const useUserCommunities: (username: string) => CommunityView[] = USE_BACKEND ? S.useUserCommunitiesServer : useUserCommunitiesMock;
function useUserCommunitiesMock(username: string) {
  const { list } = useCommunitiesMock();
  const communities = useDb((s) => s.communities);
  return useMemo(() => {
    const u = username === "me" || username === me().username ? me() : USERS.find((x) => x.username === username);
    if (!u) return [];
    if (u.id === ME_ID) return list.filter((c) => c.myStatus === "member");
    return list.filter((c) => communities.find((x) => x.slug === c.slug)?.memberIds.includes(u.id));
  }, [list, communities, username]);
}

/** Slugs of the communities I'm a member of. */
export const useJoinedCommunities: () => string[] = USE_BACKEND ? S.useJoinedCommunitiesServer : () => useDb((s) => s.joinedCommunities);

// ---------------------------------------------------------------- membership
export const joinCommunity: (slug: string) => Promise<unknown> = USE_BACKEND
  ? S.joinCommunityServer
  : async (slug) => {
      const c = findMock(slug);
      if (!c) return;
      if (db().communityMod[slug]?.banned.includes(ME_ID)) throw new Error("banned");
      if (c.visibility === "closed" && c.ownerId !== ME_ID) {
        db().set((s) => ({ communityRequests: s.communityRequests.includes(slug) ? s.communityRequests : [...s.communityRequests, slug] }));
        return;
      }
      db().set((s) => ({ joinedCommunities: s.joinedCommunities.includes(slug) ? s.joinedCommunities : [...s.joinedCommunities, slug] }));
    };
export const leaveCommunity: (slug: string) => Promise<unknown> = USE_BACKEND
  ? S.leaveCommunityServer
  : async (slug) => {
      if (findMock(slug)?.ownerId === ME_ID) throw new Error("owner_cannot_leave");
      db().set((s) => ({ joinedCommunities: s.joinedCommunities.filter((x) => x !== slug), communityRequests: s.communityRequests.filter((x) => x !== slug) }));
    };
/** Join if not a member (or send a request to a closed one), leave otherwise. */
export function toggleCommunity(slug: string, isMember: boolean) {
  return isMember ? leaveCommunity(slug) : joinCommunity(slug);
}

const SUBJECT_COLOR = (id: string) => SUBJECT_TREE.find((s) => s.id === id)?.color ?? "#81b64c";
export const communityColor = SUBJECT_COLOR;

/** Creates a community (I'm its owner); resolves to its slug. */
export const createCommunity: (input: CommunityCreatePayload) => Promise<string> = USE_BACKEND
  ? S.createCommunityServer
  : async (input) => {
      const base =
        input.name
          .toLowerCase()
          .replace(/[ʻʼ’‘'`]/g, "")
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "") || "guruh";
      let slug = base;
      for (let i = 2; findMock(slug); i++) slug = `${base}-${i}`;
      const c: Community = {
        slug, name: input.name, description: input.description ?? "", subjectId: input.subjectId, region: input.region,
        memberIds: [ME_ID], ownerId: ME_ID, visibility: input.visibility ?? "open", announcements: [], events: [], rating: me().ratings[input.subjectId]?.rating ?? 1200,
      };
      db().set((s) => ({ communities: [c, ...s.communities], joinedCommunities: [...s.joinedCommunities, slug] }));
      return slug;
    };
export const updateCommunity: (slug: string, patch: { name?: string; description?: string; visibility?: CommunityVisibility }) => Promise<void> = USE_BACKEND
  ? S.updateCommunityServer
  : async (slug, patch) => db().set((s) => ({ communities: s.communities.map((c) => (c.slug === slug ? { ...c, ...patch } : c)) }));
export const deleteCommunity: (slug: string) => Promise<void> = USE_BACKEND
  ? S.deleteCommunityServer
  : async (slug) =>
      db().set((s) => ({
        communities: s.communities.filter((c) => c.slug !== slug),
        joinedCommunities: s.joinedCommunities.filter((x) => x !== slug),
        communityPosts: s.communityPosts.filter((p) => p.slug !== slug),
      }));

// ---------------------------------------------------------------- feed
function postView(p: MockCommunityPost, canModerate: boolean): CommunityPost {
  const reactions = { like: 0, fire: 0, clap: 0, idea: 0 } as Record<CommunityReactionCode, number>;
  const mine: CommunityReactionCode[] = [];
  for (const { code } of COMMUNITY_REACTIONS) {
    const ids = p.reactions[code] ?? [];
    reactions[code] = ids.length;
    if (ids.includes(ME_ID)) mine.push(code);
  }
  return {
    id: p.id, communityId: p.slug, author: userRef(p.authorId), kind: p.kind, text: p.text, ...(p.challenge ? { challenge: p.challenge } : {}),
    reactions, myReactions: mine, commentCount: p.comments.length, canDelete: p.authorId === ME_ID || canModerate, at: p.at,
  };
}

/** Feed, newest first. `enabled` = the viewer may read it (open community or member). */
export const useCommunityFeed: (slug: string, enabled: boolean) => CommunityFeed = USE_BACKEND ? S.useCommunityFeedServer : useCommunityFeedMock;
function useCommunityFeedMock(slug: string, enabled: boolean): CommunityFeed {
  const all = useDb((s) => s.communityPosts);
  const { community } = useCommunityMock(slug);
  const mod = isAdmin(community?.myRole);
  const posts = useMemo(
    () => (enabled ? all.filter((p) => p.slug === slug).sort((a, b) => b.at - a.at).map((p) => postView(p, mod)) : []),
    [all, slug, enabled, mod],
  );
  return { posts, hasMore: false, loadingMore: false, loadMore: () => {}, loaded: true };
}

const patchMockPost = (id: string, fn: (p: MockCommunityPost) => MockCommunityPost) => db().set((s) => ({ communityPosts: s.communityPosts.map((p) => (p.id === id ? fn(p) : p)) }));

export const createCommunityPost: (slug: string, text: string, kind: "post" | "announcement") => Promise<void> = USE_BACKEND
  ? S.createCommunityPostServer
  : async (slug, text, kind) => {
      const post: MockCommunityPost = { id: `p-${uid()}`, slug, authorId: ME_ID, kind, text, at: Date.now(), reactions: {}, comments: [] };
      db().set((s) => ({ communityPosts: [post, ...s.communityPosts] }));
    };
export const removeCommunityPost: (slug: string, postId: string) => Promise<void> = USE_BACKEND
  ? S.removeCommunityPostServer
  : async (_slug, postId) => db().set((s) => ({ communityPosts: s.communityPosts.filter((p) => p.id !== postId) }));
export const reactToPost: (slug: string, postId: string, code: CommunityReactionCode) => Promise<void> = USE_BACKEND
  ? S.reactToPostServer
  : async (_slug, postId, code) =>
      patchMockPost(postId, (p) => {
        const ids = p.reactions[code] ?? [];
        return { ...p, reactions: { ...p.reactions, [code]: ids.includes(ME_ID) ? ids.filter((x) => x !== ME_ID) : [...ids, ME_ID] } };
      });

/**
 * Posts a duel challenge to the feed. Real mode: a `/d/:code` challenge any member can accept; resolves with it
 * (go to `waitingPath(challenge)`). Mock: a plain post, null (screens start a bot duel instead).
 */
export const postCommunityDuel: (slug: string, o: { mode: DuelMode; rated: boolean }) => Promise<ChatChallenge | null> = USE_BACKEND
  ? S.postCommunityDuelServer
  : async (slug, o) => {
      const c = findMock(slug);
      const subject = SUBJECT_TREE.find((s) => s.id === c?.subjectId)?.name ?? "";
      await createCommunityPostMockDuel(slug, `Kim duelga chiqadi? ${subject} · ${o.mode[0].toUpperCase()}${o.mode.slice(1)}`);
      return null;
    };
async function createCommunityPostMockDuel(slug: string, text: string) {
  const post: MockCommunityPost = { id: `p-${uid()}`, slug, authorId: ME_ID, kind: "duel", text, at: Date.now(), reactions: {}, comments: [] };
  db().set((s) => ({ communityPosts: [post, ...s.communityPosts] }));
}

export const usePostComments: (slug: string, postId: string, enabled: boolean) => CommunityComment[] | undefined = USE_BACKEND
  ? S.usePostCommentsServer
  : usePostCommentsMock;
function usePostCommentsMock(slug: string, postId: string, enabled: boolean) {
  const post = useDb((s) => s.communityPosts.find((p) => p.id === postId));
  const { community } = useCommunityMock(slug);
  const mod = isAdmin(community?.myRole);
  return useMemo(
    () => (enabled && post ? post.comments.map((c) => ({ id: c.id, postId, author: userRef(c.authorId), text: c.text, canDelete: c.authorId === ME_ID || mod, at: c.at })) : undefined),
    [enabled, post, postId, mod],
  );
}
export const addPostComment: (slug: string, postId: string, text: string) => Promise<void> = USE_BACKEND
  ? S.addPostCommentServer
  : async (_slug, postId, text) => patchMockPost(postId, (p) => ({ ...p, comments: [...p.comments, { id: uid(), authorId: ME_ID, text, at: Date.now() }] }));
export const removePostComment: (slug: string, postId: string, commentId: string) => Promise<void> = USE_BACKEND
  ? S.removePostCommentServer
  : async (_slug, postId, commentId) => patchMockPost(postId, (p) => ({ ...p, comments: p.comments.filter((c) => c.id !== commentId) }));

// ---------------------------------------------------------------- members, leaderboard, moderation
export const useCommunityMembers: (slug: string, status: "member" | "pending" | "banned", enabled?: boolean) => CommunityMember[] = USE_BACKEND
  ? S.useCommunityMembersServer
  : useCommunityMembersMock;
function useCommunityMembersMock(slug: string, status: "member" | "pending" | "banned"): CommunityMember[] {
  const communities = useDb((s) => s.communities);
  const joined = useDb((s) => s.joinedCommunities);
  const mod = useDb((s) => s.communityMod);
  return useMemo(() => {
    const c = communities.find((x) => x.slug === slug);
    if (!c) return [];
    if (status === "pending") return [];
    if (status === "banned") return (mod[slug]?.banned ?? []).map((id) => ({ user: userRef(id), role: "member" as const, status: "banned" as const, since: 0 }));
    return mockMemberIds(c, joined).map((id) => ({ user: userRef(id), role: mockRole(c, id, mod), status: "member" as const, since: 0 }));
  }, [communities, joined, mod, slug, status]);
}

export const useCommunityLeaderboard: (slug: string, sort: "rating" | "weekly", enabled?: boolean) => CommunityLeaderRow[] = USE_BACKEND
  ? S.useCommunityLeaderboardServer
  : useCommunityLeaderboardMock;
function useCommunityLeaderboardMock(slug: string, sort: "rating" | "weekly"): CommunityLeaderRow[] {
  const members = useCommunityMembersMock(slug, "member");
  const subjectId = useDb((s) => s.communities.find((c) => c.slug === slug)?.subjectId ?? "math");
  return useMemo(() => {
    const rows = members.map((m) => {
      const u = m.user.id === ME_ID ? me() : userById(m.user.id);
      return { user: m.user, role: m.role, rating: u?.ratings[subjectId]?.rating ?? 1200, games: u?.ratings[subjectId]?.games ?? 0, weeklyXp: u?.weeklyXp ?? 0, isMe: m.user.id === ME_ID };
    });
    rows.sort((a, b) => (sort === "rating" ? b.rating - a.rating : b.weeklyXp - a.weeklyXp));
    return rows.map((r, i) => ({ rank: i + 1, ...r }));
  }, [members, subjectId, sort]);
}

const setMod = (slug: string, fn: (m: { admins: string[]; banned: string[] }) => { admins: string[]; banned: string[] }) =>
  db().set((s) => ({ communityMod: { ...s.communityMod, [slug]: fn(s.communityMod[slug] ?? { admins: [], banned: [] }) } }));
const dropMember = (slug: string, userId: string) => db().set((s) => ({ communities: s.communities.map((c) => (c.slug === slug ? { ...c, memberIds: c.memberIds.filter((x) => x !== userId) } : c)) }));

export const decideJoinRequest: (slug: string, userId: string, accept: boolean) => Promise<void> = USE_BACKEND ? S.decideJoinRequestServer : async () => {};
export const kickMember: (slug: string, userId: string) => Promise<void> = USE_BACKEND ? S.kickMemberServer : async (slug, userId) => dropMember(slug, userId);
export const banMember: (slug: string, userId: string) => Promise<void> = USE_BACKEND
  ? S.banMemberServer
  : async (slug, userId) => {
      dropMember(slug, userId);
      setMod(slug, (m) => ({ ...m, banned: [...new Set([...m.banned, userId])] }));
    };
export const unbanMember: (slug: string, userId: string) => Promise<void> = USE_BACKEND
  ? S.unbanMemberServer
  : async (slug, userId) => setMod(slug, (m) => ({ ...m, banned: m.banned.filter((x) => x !== userId) }));
export const setMemberRole: (slug: string, userId: string, role: "admin" | "member") => Promise<void> = USE_BACKEND
  ? S.setMemberRoleServer
  : async (slug, userId, role) => setMod(slug, (m) => ({ ...m, admins: role === "admin" ? [...new Set([...m.admins, userId])] : m.admins.filter((x) => x !== userId) }));

// ---------------------------------------------------------------- group vs group
export const useCommunityBattles: (slug: string, enabled?: boolean) => CommunityBattle[] = USE_BACKEND ? S.useCommunityBattlesServer : useCommunityBattlesMock;
function useCommunityBattlesMock(slug: string) {
  const all = useDb((s) => s.communityBattles);
  return useMemo(() => all.filter((b) => b.from.slug === slug || b.to.slug === slug).map((b) => ({ ...b, incoming: b.to.slug === slug })), [all, slug]);
}
export const challengeCommunity: (slug: string, rival: string) => Promise<void> = USE_BACKEND
  ? S.challengeCommunityServer
  : async (slug, rival) => {
      const a = findMock(slug);
      const b = findMock(rival);
      if (!a || !b) return;
      const battle: CommunityBattle = { id: uid(), from: { slug, name: a.name }, to: { slug: rival, name: b.name }, subjectId: a.subjectId, status: "pending", incoming: false, createdAt: Date.now() };
      db().set((s) => ({ communityBattles: [battle, ...s.communityBattles] }));
    };
export const decideBattle: (slug: string, id: string, action: "accept" | "decline" | "cancel") => Promise<void> = USE_BACKEND
  ? S.decideBattleServer
  : async (_slug, id, action) =>
      db().set((s) => ({
        communityBattles: s.communityBattles.map((b) => (b.id === id ? { ...b, status: action === "accept" ? "accepted" : action === "decline" ? "declined" : "cancelled" } : b)),
      }));
