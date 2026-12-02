"use client";

/**
 * Real-backend social layer (NEXT_PUBLIC_USE_MOCK=0): friends, 1:1 messages, notifications, unread counters.
 * `lib/api/index.ts` picks these or the mock versions once at module load, so screens keep the same hooks.
 * Server rows are mapped to the mock shapes (Friendship + user, Thread, Message, Notification); my own messages get
 * `from: ME_ID` so the screens' "mine" checks work unchanged. Live updates: `useSocialLive()` (one socket per tab).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { io } from "socket.io-client";
import { toast } from "sonner";
import { apiGet, apiPost, apiRequest, ensureLogin, getToken } from "@/lib/backend";
import { getQueryClient } from "@/lib/query-client";
import { ME_ID, type MockUser } from "@/mocks/db/users";
import type { FriendStatus, Message, Notification, Thread } from "@/mocks/db/world";
import type { AppNotification, ChatChallenge, ChatMessage, MessagesReadPayload } from "@/lib/types/events";
import type { DuelMode } from "@/lib/types/domain";
import { profileToUser, type ServerProfile } from "./server";

// ---------- Server shapes (backend/src/routes/social.ts) ----------
type ServerCard = ServerProfile; // public user + ratings (history empty)
interface ServerFriend {
  user: ServerCard;
  status: FriendStatus;
  since: string;
  h2h: { w: number; l: number; d: number };
}
interface ServerConversation {
  conversationId: string;
  peer: ServerCard;
  unread: number;
  lastMessage: ChatMessage;
  readAt: number | null;
}
interface ServerHistory {
  conversationId: string | null;
  messages: ChatMessage[];
  hasMore: boolean;
  peerReadAt: number | null;
  peer: ServerCard;
}
interface ServerNotifications {
  items: AppNotification[];
  hasMore: boolean;
  unread: number;
}
export interface UnreadCounts {
  messages: number;
  conversations: number;
  notifications: number;
}

export type FriendRow = { userId: string; status: FriendStatus; since: number; h2h: { w: number; l: number; d: number }; user: MockUser };

const KEYS = {
  friends: ["friends"] as const,
  suggestions: ["friends", "suggestions"] as const,
  threads: ["threads"] as const,
  thread: (peerId: string) => ["thread", peerId] as const,
  notifications: ["notifications"] as const,
  unread: ["unread"] as const,
};
const qc = () => getQueryClient();

// ---------- Users seen in social responses (so `userById` resolves server ids) ----------
const known = new Map<string, MockUser>();
export const knownUser = (id: string) => known.get(id);
function remember(card: ServerCard): MockUser {
  const u = profileToUser(card, false);
  known.set(u.id, u);
  return u;
}

/** My server user id, read from the JWT (`sub`) so it never depends on a stale session store. */
function myId(): string | null {
  const t = getToken();
  if (!t) return null;
  try {
    const b64 = t.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return (JSON.parse(atob(b64)) as { sub?: string }).sub ?? null;
  } catch {
    return null;
  }
}

const toMessage = (m: ChatMessage, me: string | null): Message => ({
  id: m.id,
  from: m.from === me ? ME_ID : m.from,
  text: m.text,
  at: m.at,
  kind: m.kind,
  ...(m.challenge ? { challenge: m.challenge } : {}),
});

const toNotification = (n: AppNotification): Notification => ({ id: n.id, kind: n.kind, text: n.text, href: n.href, at: n.at, read: n.read });

// ---------- Friends ----------
async function fetchFriends(): Promise<FriendRow[]> {
  const rows = await apiGet<ServerFriend[]>("/friends");
  return rows.map((r) => ({ userId: r.user.id, status: r.status, since: new Date(r.since).getTime(), h2h: r.h2h, user: remember(r.user) }));
}

export function useFriendsServer(): FriendRow[] {
  const { data } = useQuery({ queryKey: KEYS.friends, queryFn: fetchFriends, staleTime: 10_000 });
  return data ?? EMPTY_FRIENDS;
}
const EMPTY_FRIENDS: FriendRow[] = [];

export function friendStatusServer(userId: string): FriendStatus | undefined {
  return qc().getQueryData<FriendRow[]>(KEYS.friends)?.find((f) => f.userId === userId)?.status;
}

/** Optimistically sets my side of the relation, runs the request, then reloads the list. */
async function changeFriend(userId: string, next: FriendStatus | null, run: () => Promise<unknown>) {
  const prev = qc().getQueryData<FriendRow[]>(KEYS.friends);
  if (prev) {
    const row = prev.find((f) => f.userId === userId);
    const rest = prev.filter((f) => f.userId !== userId);
    const user = row?.user ?? known.get(userId);
    qc().setQueryData(KEYS.friends, next && user ? [...rest, { userId, status: next, since: Date.now(), h2h: row?.h2h ?? { w: 0, l: 0, d: 0 }, user }] : rest);
  }
  try {
    await run();
  } catch (e) {
    if (prev) qc().setQueryData(KEYS.friends, prev);
    toast.error("Amal bajarilmadi — server bilan aloqa yo‘q");
    throw e;
  } finally {
    void qc().invalidateQueries({ queryKey: KEYS.friends });
  }
}

const peerPath = (userId: string) => encodeURIComponent(userId);
const quiet = (p: Promise<unknown>) => void p.catch(() => {});

export function sendFriendRequestServer(userId: string) {
  quiet(changeFriend(userId, "outgoing", () => apiPost(`/friends/${peerPath(userId)}`, {})));
}
export function respondFriendRequestServer(userId: string, accept: boolean) {
  quiet(
    changeFriend(userId, accept ? "accepted" : null, () =>
      accept ? apiPost(`/friends/${peerPath(userId)}/accept`, {}) : apiRequest("DELETE", `/friends/${peerPath(userId)}`),
    ),
  );
}
export function removeFriendServer(userId: string) {
  quiet(changeFriend(userId, null, () => apiRequest("DELETE", `/friends/${peerPath(userId)}`)));
}
export function blockUserServer(userId: string) {
  quiet(changeFriend(userId, "blocked", () => apiPost(`/friends/${peerPath(userId)}/block`, {})));
}
export function unblockUserServer(userId: string) {
  removeFriendServer(userId);
}
/** "Undo" after removing a friend: the server can't restore a friendship one-sidedly, so this re-sends a request. */
export function restoreFriendshipServer(f: { userId: string }) {
  sendFriendRequestServer(f.userId);
}

export function useSuggestedUsersServer(): MockUser[] {
  const { data } = useQuery({
    queryKey: KEYS.suggestions,
    queryFn: async () => (await apiGet<ServerCard[]>("/friends/suggestions?limit=8")).map(remember),
    staleTime: 5 * 60_000, // a snapshot, so a just-requested user stays in the list
  });
  return data ?? EMPTY_USERS;
}
const EMPTY_USERS: MockUser[] = [];

// ---------- Messages ----------
async function fetchThreads(): Promise<Thread[]> {
  const me = myId();
  const list = await apiGet<ServerConversation[]>("/messages");
  return list.map((c) => {
    remember(c.peer);
    return { userId: c.peer.id, unread: c.unread, messages: [toMessage(c.lastMessage, me)] };
  });
}

/** Conversation list. Each thread holds only its last message (full history: `useThreadServer`). */
export function useThreadsServer(): Thread[] {
  const { data } = useQuery({ queryKey: KEYS.threads, queryFn: fetchThreads, staleTime: 10_000 });
  return data ?? EMPTY_THREADS;
}
const EMPTY_THREADS: Thread[] = [];

interface ThreadCache {
  messages: ChatMessage[];
  hasMore: boolean;
  peer: MockUser;
}

const PAGE = 30;
async function fetchThreadPage(peerId: string, before?: string) {
  const qs = new URLSearchParams({ limit: String(PAGE) });
  if (before) qs.set("before", before);
  return apiGet<ServerHistory>(`/messages/${peerPath(peerId)}?${qs}`);
}

/** Adds messages to a cached thread (dedup by id, kept in time order). */
function mergeInto(peerId: string, msgs: ChatMessage[], where: "append" | "prepend", hasMore?: boolean) {
  qc().setQueryData<ThreadCache>(KEYS.thread(peerId), (prev) => {
    if (!prev) return prev;
    const seen = new Set(prev.messages.map((m) => m.id));
    const fresh = msgs.filter((m) => !seen.has(m.id));
    const messages = where === "append" ? [...prev.messages, ...fresh] : [...fresh, ...prev.messages];
    messages.sort((a, b) => a.at - b.at);
    return { ...prev, messages, hasMore: hasMore ?? prev.hasMore };
  });
}

export interface ThreadView {
  thread: Thread | undefined;
  peer: MockUser | undefined;
  hasMore: boolean;
  loadingOlder: boolean;
  loadOlder: () => void;
}

/** Full history with one user: latest page first, older pages on demand. */
export function useThreadServer(userId: string): ThreadView {
  const { data } = useQuery({
    queryKey: KEYS.thread(userId),
    queryFn: async (): Promise<ThreadCache> => {
      const page = await fetchThreadPage(userId);
      return { messages: page.messages, hasMore: page.hasMore, peer: remember(page.peer) };
    },
    staleTime: 60_000,
  });
  const unread = useThreadsServer().find((t) => t.userId === userId)?.unread ?? 0;
  const [loadingOlder, setLoadingOlder] = useState(false);
  const oldest = data?.messages[0]?.id;
  const loadOlder = useCallback(() => {
    if (!oldest || loadingOlder) return;
    setLoadingOlder(true);
    fetchThreadPage(userId, oldest)
      .then((page) => mergeInto(userId, page.messages, "prepend", page.hasMore))
      .catch(() => toast.error("Xabarlar yuklanmadi"))
      .finally(() => setLoadingOlder(false));
  }, [userId, oldest, loadingOlder]);
  const thread = useMemo(() => {
    if (!data) return undefined;
    const me = myId();
    return { userId, unread, messages: data.messages.map((m) => toMessage(m, me)) };
  }, [data, unread, userId]);
  return { thread, peer: data?.peer ?? known.get(userId), hasMore: !!data?.hasMore, loadingOlder, loadOlder };
}

function afterSend(peerId: string, m: ChatMessage) {
  mergeInto(peerId, [m], "append");
  void qc().invalidateQueries({ queryKey: KEYS.threads });
}

export function sendMessageServer(userId: string, text: string) {
  apiPost<ChatMessage>(`/messages/${peerPath(userId)}`, { kind: "text", text })
    .then((m) => afterSend(userId, m))
    .catch((e: unknown) => toast.error((e as { message?: string })?.message === "not_friends" ? "Faqat do‘stlarga yozish mumkin" : "Xabar yuborilmadi"));
}

export interface DuelInviteOptions {
  subjectId: string;
  mode: DuelMode;
  rated: boolean;
}

/** Creates a `/d/:code` challenge on the server and sends it to the friend as a duel_invite message. */
export async function inviteToDuelServer(userId: string, o: DuelInviteOptions): Promise<ChatChallenge> {
  const m = await apiPost<ChatMessage>(`/messages/${peerPath(userId)}`, { kind: "duel_invite", challenge: { subjectId: o.subjectId, mode: o.mode, rated: o.rated } });
  afterSend(userId, m);
  return m.challenge!;
}

export function markThreadReadServer(userId: string) {
  const zero = (list?: Thread[]) => list?.map((t) => (t.userId === userId ? { ...t, unread: 0 } : t));
  qc().setQueryData<Thread[]>(KEYS.threads, zero);
  quiet(apiPost(`/messages/${peerPath(userId)}/read`, {}).then(() => qc().invalidateQueries({ queryKey: KEYS.unread })));
}

// ---------- Notifications ----------
export function useNotificationsServer(): Notification[] {
  const { data } = useQuery({
    queryKey: KEYS.notifications,
    queryFn: async () => (await apiGet<ServerNotifications>("/notifications?limit=50")).items.map(toNotification),
    staleTime: 10_000,
  });
  return data ?? EMPTY_NOTIFS;
}
const EMPTY_NOTIFS: Notification[] = [];

function markRead(ids?: string[]) {
  qc().setQueryData<Notification[]>(KEYS.notifications, (list) => list?.map((n) => (!ids || ids.includes(n.id) ? { ...n, read: true } : n)));
  qc().setQueryData<UnreadCounts>(KEYS.unread, (u) => (u && !ids ? { ...u, notifications: 0 } : u));
  quiet(apiPost<{ unread: number }>("/notifications/read", ids ? { ids } : {}).then((r) => qc().setQueryData<UnreadCounts>(KEYS.unread, (u) => (u ? { ...u, notifications: r.unread } : u))));
}
export const markAllReadServer = () => markRead();
export const markNotificationReadServer = (id: string) => markRead([id]);

// ---------- Unread badges ----------
export function useUnreadServer(): { messages: number; notifications: number } {
  const { data } = useQuery({ queryKey: KEYS.unread, queryFn: () => apiGet<UnreadCounts>("/unread"), staleTime: 30_000 });
  return { messages: data?.messages ?? 0, notifications: data?.notifications ?? 0 };
}

// ---------- Live updates (Socket.IO) ----------
const TOAST_KINDS: AppNotification["kind"][] = ["friend_request", "friend_accepted", "duel_invite", "rematch_missed", "daily_turn", "league", "community", "assignment", "tournament", "moderation", "class_duel"];

/**
 * Mount once in the app shell (real mode). Keeps message/notification caches in sync with the server:
 * `message.new` → append to the open thread + refresh list/badges; `message.read` (from another tab or the
 * peer) → refresh badges; `notification.new` → prepend + toast + refresh friends on friend events.
 */
export function useSocialLive(enabled: boolean, onOpen: (href: string) => void) {
  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_SOCKET_URL;
    if (!enabled || !url) return;
    let closed = false;
    let off = () => {};
    void ensureLogin()
      .then((token) => {
        if (closed) return;
        const s = io(url, { transports: ["websocket"], auth: { token } });
        s.on("message.new", (m: ChatMessage) => {
          const me = myId();
          const peer = m.from === me ? m.to : m.from;
          mergeInto(peer, [m], "append");
          void qc().invalidateQueries({ queryKey: KEYS.threads });
          if (m.from !== me) void qc().invalidateQueries({ queryKey: KEYS.unread });
        });
        s.on("message.read", (p: MessagesReadPayload) => {
          if (p.readerId === myId()) {
            void qc().invalidateQueries({ queryKey: KEYS.threads });
            void qc().invalidateQueries({ queryKey: KEYS.unread });
          }
        });
        s.on("notification.new", (n: AppNotification) => {
          qc().setQueryData<Notification[]>(KEYS.notifications, (list) => (list && !list.some((x) => x.id === n.id) ? [toNotification(n), ...list] : list));
          void qc().invalidateQueries({ queryKey: KEYS.unread });
          if (n.kind === "friend_request" || n.kind === "friend_accepted") void qc().invalidateQueries({ queryKey: KEYS.friends });
          // Daily duel turn / result → refresh the daily lists; any duel result or week end → league standing + profile XP.
          if (n.kind === "daily_turn" || n.kind === "duel_result") void qc().invalidateQueries({ queryKey: ["daily"] });
          if (n.kind === "duel_result" || n.kind === "league") {
            void qc().invalidateQueries({ queryKey: ["league"] });
            void qc().invalidateQueries({ queryKey: ["me"] });
          }
          // Community events (join request / accepted / mention / comment / 5×5) → refresh every community view.
          if (n.kind === "community") void qc().invalidateQueries({ queryKey: ["communities"] });
          // Teacher classes: new assignment / due soon / graded / due-date summary → refresh class + assignment views.
          if (n.kind === "assignment") {
            void qc().invalidateQueries({ queryKey: ["classes"] });
            void qc().invalidateQueries({ queryKey: ["assignments"] });
          }
          // Tournament starting / paired / finished / cancelled → refresh tournament lists and pages.
          if (n.kind === "tournament") void qc().invalidateQueries({ queryKey: ["tournaments"] });
          if (n.kind === "duel_invite" || n.kind === "class_duel") {
            // A duel invite is time-sensitive: keep it on screen (top right) with a direct "accept" key.
            toast(n.kind === "class_duel" ? "Ustoz dueli" : "Duelga taklif", {
              description: n.text,
              duration: 30_000,
              icon: "⚔️",
              action: { label: "Qabul qilish", onClick: () => onOpen(n.href) },
              cancel: { label: "Keyinroq", onClick: () => {} },
            });
          } else if (TOAST_KINDS.includes(n.kind)) toast(n.text, { action: { label: "Ochish", onClick: () => onOpen(n.href) } });
        });
        // A reconnect may have missed events: refetch what is cached.
        s.io.on("reconnect", () => void qc().invalidateQueries({ predicate: (q) => ["threads", "thread", "unread", "notifications", "friends"].includes(String(q.queryKey[0])) }));
        off = () => s.disconnect();
      })
      .catch(() => {});
    return () => {
      closed = true;
      off();
    };
  }, [enabled, onOpen]);
}
