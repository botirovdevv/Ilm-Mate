"use client";

/**
 * Communities on the real backend (NEXT_PUBLIC_USE_MOCK=0) — REST /api/communities (backend/CLAUDE.md → Communities).
 * `lib/api/communities.ts` picks these or the mock versions once at module load; screens import from `@/lib/api`.
 * All cache keys start with "communities", so a mutation (or a live `community` notification) refreshes them in one go.
 */
import { useCallback, useMemo } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ApiError, apiGet, apiPost, apiRequest } from "@/lib/backend";
import { getQueryClient } from "@/lib/query-client";
import type {
  ChatChallenge,
  CommunityBattle,
  CommunityComment,
  CommunityCreatePayload,
  CommunityInfo,
  CommunityLeaderRow,
  CommunityMember,
  CommunityPost,
  CommunityPostsPage,
  CommunityReactionCode,
  CommunityVisibility,
} from "@/lib/types/events";
import type { DuelMode } from "@/lib/types/domain";
import type { CommunityFeed, CommunityView } from "./communities-types";

const qc = () => getQueryClient();
const enc = encodeURIComponent;
export const COMMUNITY_KEYS = {
  all: ["communities"] as const,
  list: ["communities", "list"] as const,
  one: (slug: string) => ["communities", "one", slug] as const,
  feed: (slug: string) => ["communities", "feed", slug] as const,
  comments: (slug: string, postId: string) => ["communities", "comments", slug, postId] as const,
  members: (slug: string, status: string) => ["communities", "members", slug, status] as const,
  board: (slug: string, sort: string) => ["communities", "board", slug, sort] as const,
  battles: (slug: string) => ["communities", "battles", slug] as const,
};
const refreshAll = () => qc().invalidateQueries({ queryKey: COMMUNITY_KEYS.all });

/** Uzbek message for a failed community request. */
export function communityErrorText(e: unknown): string {
  if (!(e instanceof ApiError)) return "Tarmoq xatosi — qayta urinib ko‘ring";
  const code = e.body.error;
  return (
    {
      banned: "Siz bu guruhdan chetlatilgansiz",
      members_only: "Faqat a’zolar uchun",
      not_member: "Avval guruhga qo‘shiling",
      not_admin: "Faqat adminlar uchun",
      not_owner: "Faqat guruh egasi uchun",
      owner_cannot_leave: "Guruh egasi chiqib keta olmaydi",
      forbidden: "Ruxsat yo‘q",
      too_many_requests: "Juda tez — biroz kuting",
      too_many_communities: "Guruhlar soni chegarasiga yetdingiz",
      already_pending: "Bu guruhga chaqiruv allaqachon yuborilgan",
      not_pending: "Chaqiruv allaqachon hal qilingan",
      not_found: "Guruh topilmadi",
      invalid_input: "Ma’lumotlarni tekshiring",
    } as Record<string, string>
  )[code ?? ""] ?? "Amal bajarilmadi";
}

// ---------- Communities ----------
const view = (c: CommunityInfo): CommunityView => ({ ...c, events: [] });

export function useCommunitiesServer(): { list: CommunityView[]; loaded: boolean } {
  const { data, isFetched } = useQuery({
    queryKey: COMMUNITY_KEYS.list,
    queryFn: async () => (await apiGet<CommunityInfo[]>("/communities?limit=100")).map(view),
    staleTime: 10_000,
  });
  return { list: data ?? EMPTY, loaded: isFetched };
}
const EMPTY: CommunityView[] = [];

export function useCommunityServer(slug: string): { community: CommunityView | undefined; loaded: boolean } {
  const { data, isFetched } = useQuery({
    queryKey: COMMUNITY_KEYS.one(slug),
    queryFn: async () => {
      try {
        return view(await apiGet<CommunityInfo>(`/communities/${enc(slug)}`));
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return null;
        throw e;
      }
    },
    staleTime: 5_000,
  });
  return { community: data ?? undefined, loaded: isFetched };
}

/** Communities a user is a member of (profile "Guruhlar" tab). */
export function useUserCommunitiesServer(username: string): CommunityView[] {
  const { data } = useQuery({
    queryKey: ["communities", "of", username.toLowerCase()],
    queryFn: async () => (await apiGet<CommunityInfo[]>(`/communities?member=${enc(username)}&limit=100`)).map(view),
    enabled: !!username,
  });
  return data ?? EMPTY;
}

export function useJoinedCommunitiesServer(): string[] {
  const { list } = useCommunitiesServer();
  return useMemo(() => list.filter((c) => c.myStatus === "member").map((c) => c.slug), [list]);
}

async function afterChange<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } finally {
    void refreshAll();
  }
}

export const joinCommunityServer = (slug: string) => afterChange(apiPost<CommunityInfo>(`/communities/${enc(slug)}/join`, {}));
export const leaveCommunityServer = (slug: string) => afterChange(apiPost<CommunityInfo>(`/communities/${enc(slug)}/leave`, {}));
export const createCommunityServer = async (input: CommunityCreatePayload) => (await afterChange(apiPost<CommunityInfo>("/communities", input))).slug;
export const updateCommunityServer = (slug: string, patch: { name?: string; description?: string; visibility?: CommunityVisibility }) =>
  afterChange(apiRequest<CommunityInfo>("PATCH", `/communities/${enc(slug)}`, patch)).then(() => undefined);
export const deleteCommunityServer = (slug: string) => afterChange(apiRequest("DELETE", `/communities/${enc(slug)}`)).then(() => undefined);

// ---------- Feed ----------
const PAGE = 20;

export function useCommunityFeedServer(slug: string, enabled: boolean): CommunityFeed {
  const q = useInfiniteQuery({
    queryKey: COMMUNITY_KEYS.feed(slug),
    queryFn: ({ pageParam }) => apiGet<CommunityPostsPage>(`/communities/${enc(slug)}/posts?limit=${PAGE}${pageParam ? `&before=${pageParam}` : ""}`),
    initialPageParam: "",
    getNextPageParam: (last) => (last.hasMore ? last.items[last.items.length - 1]?.id : undefined),
    enabled,
    retry: false,
    staleTime: 10_000,
  });
  const posts = useMemo(() => q.data?.pages.flatMap((p) => p.items) ?? [], [q.data]);
  const { fetchNextPage, hasNextPage, isFetchingNextPage } = q;
  const loadMore = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [fetchNextPage, hasNextPage, isFetchingNextPage]);
  return { posts, hasMore: !!hasNextPage, loadingMore: isFetchingNextPage, loadMore, loaded: q.isFetched || !enabled };
}

/** Replaces one post in the cached feed (reactions). */
function patchPost(slug: string, post: CommunityPost) {
  qc().setQueryData<{ pages: CommunityPostsPage[]; pageParams: unknown[] }>(COMMUNITY_KEYS.feed(slug), (d) =>
    d ? { ...d, pages: d.pages.map((p) => ({ ...p, items: p.items.map((x) => (x.id === post.id ? post : x)) })) } : d,
  );
}

export const createCommunityPostServer = (slug: string, text: string, kind: "post" | "announcement") =>
  afterChange(apiPost<CommunityPost>(`/communities/${enc(slug)}/posts`, { text, kind })).then(() => undefined);
export const removeCommunityPostServer = (slug: string, postId: string) => afterChange(apiRequest("DELETE", `/communities/${enc(slug)}/posts/${postId}`)).then(() => undefined);
export async function reactToPostServer(slug: string, postId: string, code: CommunityReactionCode) {
  patchPost(slug, await apiPost<CommunityPost>(`/communities/${enc(slug)}/posts/${postId}/reactions`, { code }));
}

/** Posts a `/d/:code` duel challenge to the community feed; resolves with the challenge (go wait for an opponent). */
export async function postCommunityDuelServer(slug: string, o: { mode: DuelMode; rated: boolean }): Promise<ChatChallenge | null> {
  const p = await afterChange(apiPost<CommunityPost>(`/communities/${enc(slug)}/challenges`, o));
  return p.challenge ?? null;
}

export function usePostCommentsServer(slug: string, postId: string, enabled: boolean): CommunityComment[] | undefined {
  const { data } = useQuery({
    queryKey: COMMUNITY_KEYS.comments(slug, postId),
    queryFn: () => apiGet<CommunityComment[]>(`/communities/${enc(slug)}/posts/${postId}/comments`),
    enabled,
  });
  return data;
}
export const addPostCommentServer = (slug: string, postId: string, text: string) =>
  afterChange(apiPost<CommunityComment>(`/communities/${enc(slug)}/posts/${postId}/comments`, { text })).then(() => undefined);
export const removePostCommentServer = (slug: string, postId: string, commentId: string) =>
  afterChange(apiRequest("DELETE", `/communities/${enc(slug)}/posts/${postId}/comments/${commentId}`)).then(() => undefined);

// ---------- Members, leaderboard, moderation ----------
export function useCommunityMembersServer(slug: string, status: "member" | "pending" | "banned", enabled = true): CommunityMember[] {
  const { data } = useQuery({
    queryKey: COMMUNITY_KEYS.members(slug, status),
    queryFn: () => apiGet<CommunityMember[]>(`/communities/${enc(slug)}/members?status=${status}`),
    enabled,
    retry: false,
  });
  return data ?? NO_MEMBERS;
}
const NO_MEMBERS: CommunityMember[] = [];

export function useCommunityLeaderboardServer(slug: string, sort: "rating" | "weekly", enabled = true): CommunityLeaderRow[] {
  const { data } = useQuery({
    queryKey: COMMUNITY_KEYS.board(slug, sort),
    queryFn: () => apiGet<CommunityLeaderRow[]>(`/communities/${enc(slug)}/leaderboard?sort=${sort}`),
    enabled,
    retry: false,
  });
  return data ?? NO_ROWS;
}
const NO_ROWS: CommunityLeaderRow[] = [];

const memberAction = (slug: string, userId: string, action: string, body: unknown = {}) =>
  afterChange(apiPost(`/communities/${enc(slug)}/members/${enc(userId)}/${action}`, body)).then(() => undefined);
export const decideJoinRequestServer = (slug: string, userId: string, accept: boolean) => memberAction(slug, userId, accept ? "accept" : "decline");
export const kickMemberServer = (slug: string, userId: string) => memberAction(slug, userId, "kick");
export const banMemberServer = (slug: string, userId: string) => memberAction(slug, userId, "ban");
export const unbanMemberServer = (slug: string, userId: string) => afterChange(apiRequest("DELETE", `/communities/${enc(slug)}/members/${enc(userId)}/ban`)).then(() => undefined);
export const setMemberRoleServer = (slug: string, userId: string, role: "admin" | "member") => memberAction(slug, userId, "role", { role });

// ---------- Group vs group ----------
export function useCommunityBattlesServer(slug: string, enabled = true): CommunityBattle[] {
  const { data } = useQuery({ queryKey: COMMUNITY_KEYS.battles(slug), queryFn: () => apiGet<CommunityBattle[]>(`/communities/${enc(slug)}/battles`), enabled, retry: false });
  return data ?? NO_BATTLES;
}
const NO_BATTLES: CommunityBattle[] = [];
export const challengeCommunityServer = (slug: string, rival: string) => afterChange(apiPost(`/communities/${enc(slug)}/battles`, { rival })).then(() => undefined);
export const decideBattleServer = (slug: string, id: string, action: "accept" | "decline" | "cancel") =>
  afterChange(apiPost(`/communities/${enc(slug)}/battles/${id}/${action}`, {})).then(() => undefined);

/** Live `community` notifications → refresh every community view. */
export const refreshCommunities = () => void refreshAll();
