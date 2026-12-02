"use client";

/**
 * Data access for every screen. In mock mode it reads/writes the local mock DB;
 * when the backend is ready, swap these implementations for REST calls (see lib/types/events.ts
 * for the realtime contract). Screens import only from here.
 */
import { SUBJECT_TREE, subjectById } from "@/mocks/db/content";
import { useEffect, useMemo, useState } from "react";
import { useDb } from "@/mocks/db/store";
import { USERS, ME_ID, userById as mockUserById, userByUsername, SUBJECT_IDS, type MockUser } from "@/mocks/db/users";
import {
  BADGES, FEED, NOW, REVIEW_STEPS, SEED_COMMUNITIES, SEED_TOURNAMENTS,
  type Notebook, type Room, type RoomType, type Source, type Thread,
} from "@/mocks/db/world";
import { ALL_QUESTIONS, QUESTIONS_BY_SUBJECT, questionById } from "@/mocks/questions";
import { listDuelRecords, type DuelRecord } from "@/lib/realtime/duel-records";
import { SEED_DUELS } from "@/mocks/db/world";
import { useSession } from "@/lib/stores/session-store";
import { USE_BACKEND } from "@/lib/backend";
import {
  useDuelHistoryServer, useLeaderboardServer, useMeServer, useUserServer,
  type LeaderboardRow, type LeaderboardScope,
} from "./server";
import {
  blockUserServer, friendStatusServer, inviteToDuelServer, knownUser, markAllReadServer, markThreadReadServer,
  removeFriendServer, respondFriendRequestServer, sendFriendRequestServer, sendMessageServer, useFriendsServer,
  useNotificationsServer, useSuggestedUsersServer, useThreadServer, useThreadsServer, useUnreadServer,
  type DuelInviteOptions, type FriendRow, type ThreadView,
} from "./social-server";
import type { ChatChallenge, LeagueHistoryItem, LeagueRow, LeagueStanding } from "@/lib/types/events";
import { useLeagueHistoryServer, useLeagueServer } from "./leagues-server";
import { LEAGUE_TIERS } from "@/mocks/db/users";
import {
  addTextSourceServer, askNotebookServer, copyNotebookServer, createNotebookServer, deleteNotebookServer, generateQuizServer,
  patchSourceServer, removeSourceServer, sourceErrorText, updateNotebookServer, uploadSourceServer, useNotebookLoadedServer,
  useNotebookServer, useNotebooksServer, useNotebookUsageServer,
} from "./notebook-server";
import { extractPdfText, groundedAnswer, MAX_SOURCE_CHARS, useDbHydrated, type AnswerPart, type PromptKind } from "./notebook";
import type { NotebookUsage } from "@/lib/types/events";
import { createRoomServer, useRoomsServer } from "./rooms-server";
import { reportServer } from "./moderation-server";

/** Mock users, plus (real mode) users the social layer has loaded from the server (friends, chat peers). */
export const userById = (id: string): MockUser | undefined => knownUser(id) ?? mockUserById(id);

export { USERS, ME_ID, userByUsername, BADGES, FEED, NOW, SEED_COMMUNITIES as COMMUNITIES, SEED_TOURNAMENTS as TOURNAMENTS, questionById, ALL_QUESTIONS, QUESTIONS_BY_SUBJECT, SUBJECT_IDS };
export type { MockUser };

const uid = () => Math.random().toString(36).slice(2, 9);
const db = () => useDb.getState();

// ---------- Users ----------
// Profile / home / leaderboard hooks: real REST calls when NEXT_PUBLIC_USE_MOCK=0 (see ./server.ts),
// mock DB otherwise. The choice is fixed at module load, so the hook call order never changes.

/** The signed-in user, with the live rating from the session store merged in. */
export const useMe: () => MockUser = USE_BACKEND ? useMeServer : useMeMock;
function useMeMock(): MockUser {
  const session = useSession((s) => s.user);
  return useMemo(() => {
    const base = USERS[0];
    return {
      ...base,
      ratings: { ...base.ratings, math: { ...base.ratings.math, rating: session.rating } },
    };
  }, [session.rating]);
}

export const useUser: (username: string) => MockUser | undefined = USE_BACKEND ? useUserServer : useUserMock;
function useUserMock(username: string) {
  const me = useMeMock();
  if (username === "me" || username === me.username) return me;
  return userByUsername(username);
}

// ---------- Leaderboard ----------
export type { LeaderboardScope, LeaderboardRow };
export const useLeaderboard: (subjectId: string, scope: LeaderboardScope, region?: string) => LeaderboardRow[] = USE_BACKEND
  ? useLeaderboardServer
  : useLeaderboardMock;
function useLeaderboardMock(subjectId: string, scope: LeaderboardScope, region?: string): LeaderboardRow[] {
  const me = useMeMock();
  const friendships = useDb((s) => s.friendships);
  return useMemo(() => {
    const friends = new Set(friendships.filter((f) => f.status === "accepted").map((f) => f.userId));
    let pool = [me, ...USERS.slice(1)];
    if (scope === "region") pool = pool.filter((u) => u.region === (region ?? me.region));
    if (scope === "friends") pool = pool.filter((u) => u.isMe || friends.has(u.id));
    const rows = pool
      .filter((u) => u.ratings[subjectId].rd <= 110 || u.isMe)
      .map((u) => {
        const r = u.ratings[subjectId];
        const growth = r.rating - r.history[Math.max(0, r.history.length - 8)];
        return { user: u, rating: r.rating, games: r.games, growth, provisional: r.rd > 110 };
      });
    rows.sort((a, b) => (scope === "weekly" ? b.growth - a.growth : b.rating - a.rating));
    return rows.map((row, i) => ({ ...row, rank: i + 1 }));
  }, [me, friendships, subjectId, scope, region]);
}

// ---------- Weekly XP league (PRD §8.3) ----------
// Real mode: /api/leagues/me + /history (./leagues-server.ts). Mock: a 30-player Oltin group from the mock users.
export type { LeagueStanding, LeagueHistoryItem, LeagueRow };
export const useLeague: () => LeagueStanding | undefined = USE_BACKEND ? useLeagueServer : useLeagueMock;
export const useLeagueHistory: () => LeagueHistoryItem[] = USE_BACKEND ? useLeagueHistoryServer : useLeagueHistoryMock;

/** Current league week on the Tashkent clock (UTC+5): Monday 00:00 → next Monday 00:00. */
function mockWeek(now = Date.now()) {
  const tz = 5 * 3_600_000;
  const local = new Date(now + tz);
  const dow = (local.getUTCDay() + 6) % 7;
  const start = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - dow) - tz;
  return { start, end: start + 7 * 86_400_000 };
}
function useLeagueMock(): LeagueStanding {
  const me = useMeMock();
  return useMemo(() => {
    const tier = LEAGUE_TIERS.indexOf("Oltin");
    const pool = [me, ...USERS.slice(1, 30)].map((u) => ({ u, xp: u.isMe ? 486 : u.weeklyXp })).sort((a, b) => b.xp - a.xp);
    const rows: LeagueRow[] = pool.map(({ u, xp }, i) => ({
      rank: i + 1,
      user: { id: u.id, username: u.username, name: u.name, avatarColor: u.avatarColor },
      xp,
      zone: i < 7 ? "promote" : i >= pool.length - 5 ? "demote" : "stay",
      isMe: !!u.isMe,
    }));
    const w = mockWeek();
    const mine = rows.find((r) => r.isMe)!;
    return {
      week: "", startsAt: w.start, endsAt: w.end, tier, tierName: LEAGUE_TIERS[tier], tiers: LEAGUE_TIERS, groupId: "mock", capacity: 30,
      promoteCount: 7, demoteCount: 5, myRank: mine.rank, myXp: mine.xp, todayXp: 60, dailyCap: 1000, rows,
      lastResult: MOCK_LEAGUE_HISTORY[0],
    };
  }, [me]);
}
const MOCK_LEAGUE_HISTORY: LeagueHistoryItem[] = [
  { week: "", tier: 1, tierName: "Kumush", rank: 3, groupSize: 30, xp: 612, result: "promoted", newTier: 2, newTierName: "Oltin", endedAt: mockWeek().start },
  { week: "", tier: 1, tierName: "Kumush", rank: 14, groupSize: 30, xp: 240, result: "stayed", newTier: 1, newTierName: "Kumush", endedAt: mockWeek().start - 7 * 86_400_000 },
];
function useLeagueHistoryMock(): LeagueHistoryItem[] {
  return MOCK_LEAGUE_HISTORY;
}

// ---------- Duels ----------
const SEED_SORTED = [...SEED_DUELS].sort((a, b) => b.finishedAt - a.finishedAt);
/** Seeded history renders on the server; locally played duels are merged in after mount. */
export const useDuelHistory: (limit?: number) => DuelRecord[] = USE_BACKEND ? useDuelHistoryServer : useDuelHistoryMock;
function useDuelHistoryMock(limit?: number): DuelRecord[] {
  const [list, setList] = useState<DuelRecord[]>(SEED_SORTED);
  useEffect(() => setList(listDuelRecords()), []);
  return limit ? list.slice(0, limit) : list;
}

export function useDaily() {
  return useDb((s) => s.daily);
}
export function finishDaily(id: string, myScore: number) {
  db().set((s) => ({
    daily: s.daily.map((d) =>
      d.id !== id
        ? d
        : { ...d, myScore, turn: "done", result: d.oppScore === null ? undefined : myScore > d.oppScore ? "win" : myScore < d.oppScore ? "loss" : "draw" },
    ),
  }));
}

// ---------- Friends ----------
// Real mode: /api/friends* (./social-server.ts). Mock: the local DB. Picked once at module load.
export const useFriends: () => FriendRow[] = USE_BACKEND ? useFriendsServer : useFriendsMock;
function useFriendsMock(): FriendRow[] {
  const friendships = useDb((s) => s.friendships);
  return useMemo(
    () => friendships.map((f) => ({ ...f, user: mockUserById(f.userId)! })).filter((f) => f.user),
    [friendships],
  );
}
export const friendStatus = USE_BACKEND ? friendStatusServer : (userId: string) => db().friendships.find((f) => f.userId === userId)?.status;

/** People to suggest as friends (rating close to mine, not related yet). */
export const useSuggestedUsers: () => MockUser[] = USE_BACKEND ? useSuggestedUsersServer : useSuggestedUsersMock;
function useSuggestedUsersMock(): MockUser[] {
  const me = useMeMock();
  const friends = useFriendsMock();
  // Snapshot so a just-requested user stays in the list with "Yuborildi".
  const [list] = useState(() => {
    const known = new Set(friends.map((f) => f.userId));
    return USERS.filter((u) => !u.isMe && !known.has(u.id))
      .map((u) => ({ u, diff: Math.abs(u.ratings.math.rating - me.ratings.math.rating) }))
      .filter((x) => x.diff <= 150)
      .sort((a, b) => a.diff - b.diff)
      .slice(0, 8)
      .map((x) => x.u);
  });
  return list;
}

export const sendFriendRequest = USE_BACKEND ? sendFriendRequestServer : sendFriendRequestMock;
function sendFriendRequestMock(userId: string) {
  db().set((s) => ({
    friendships: [...s.friendships.filter((f) => f.userId !== userId), { userId, status: "outgoing", since: Date.now(), h2h: { w: 0, l: 0, d: 0 } }],
  }));
}
export const respondFriendRequest = USE_BACKEND ? respondFriendRequestServer : respondFriendRequestMock;
function respondFriendRequestMock(userId: string, accept: boolean) {
  db().set((s) => ({
    friendships: accept
      ? s.friendships.map((f) => (f.userId === userId ? { ...f, status: "accepted", since: Date.now() } : f))
      : s.friendships.filter((f) => f.userId !== userId),
  }));
}
export const removeFriend = USE_BACKEND ? removeFriendServer : removeFriendMock;
function removeFriendMock(userId: string) {
  db().set((s) => ({ friendships: s.friendships.filter((f) => f.userId !== userId) }));
}
export const blockUser = USE_BACKEND ? blockUserServer : blockUserMock;
function blockUserMock(userId: string) {
  db().set((s) => ({
    friendships: [...s.friendships.filter((f) => f.userId !== userId), { userId, status: "blocked", since: Date.now(), h2h: { w: 0, l: 0, d: 0 } }],
  }));
}

// ---------- Messages ----------
const BAD_WORDS = ["ahmoq", "tentak", "дурак", "idiot"];
export const filterProfanity = (t: string) =>
  BAD_WORDS.reduce((acc, w) => acc.replace(new RegExp(w, "gi"), "•".repeat(w.length)), t);
export const looksLikePersonalData = (t: string) => /(\+?998[\s-]?\d{2}[\s-]?\d{3})|(\d{2}[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2})|(manzil|uyim|ko‘cha)/i.test(t);

// Real mode: /api/messages* + live `message.new` (./social-server.ts). Mock: local DB with a canned reply.
export const useThreads: () => Thread[] = USE_BACKEND ? useThreadsServer : useThreadsMock;
function useThreadsMock() {
  return useDb((s) => s.threads);
}

/** One conversation with its history (real mode pages older messages with `loadOlder`). */
export type { ThreadView, DuelInviteOptions };
export const useThread: (userId: string) => ThreadView = USE_BACKEND ? useThreadServer : useThreadMock;
function useThreadMock(userId: string): ThreadView {
  const thread = useThreadsMock().find((t) => t.userId === userId);
  return { thread, peer: mockUserById(userId), hasMore: false, loadingOlder: false, loadOlder: () => {} };
}

export const sendMessage: (userId: string, text: string) => void = USE_BACKEND
  ? (userId, text) => sendMessageServer(userId, filterProfanity(text))
  : (userId, text) => sendMessageMock(userId, text);

/**
 * Invite a friend to a duel. Real mode: the server creates a `/d/:code` challenge and sends it as a message;
 * resolves with the challenge (go to `waitingPath(challenge)` to wait for the friend). Mock: a local invite, null.
 */
export async function inviteToDuel(userId: string, o: DuelInviteOptions): Promise<ChatChallenge | null> {
  if (USE_BACKEND) return inviteToDuelServer(userId, o);
  const subject = subjectById(o.subjectId)?.name ?? o.subjectId;
  sendMessageMock(userId, `Duelga taklif: ${subject} · ${o.mode[0].toUpperCase()}${o.mode.slice(1)}`, "duel_invite");
  return null;
}
/** The challenger's waiting screen for a friend challenge. */
export const waitingPath = (c: ChatChallenge) => `/duel/live?challenge=${c.code}&host=1&subject=${c.subjectId}&mode=${c.mode}&rated=${c.rated ? 1 : 0}`;

function sendMessageMock(userId: string, text: string, kind: "text" | "duel_invite" = "text") {
  const msg = { id: uid(), from: ME_ID, text: filterProfanity(text), at: Date.now(), kind };
  db().set((s) => {
    const exists = s.threads.some((t) => t.userId === userId);
    const threads = exists
      ? s.threads.map((t) => (t.userId === userId ? { ...t, messages: [...t.messages, msg] } : t))
      : [{ userId, unread: 0, messages: [msg] }, ...s.threads];
    return { threads };
  });
  // Mock reply so the conversation feels alive.
  setTimeout(() => {
    const reply = { id: uid(), from: userId, text: kind === "duel_invite" ? "Qabul qildim! Ketdik 💪" : "👍", at: Date.now() };
    db().set((s) => ({ threads: s.threads.map((t) => (t.userId === userId ? { ...t, messages: [...t.messages, reply] } : t)) }));
  }, 1400);
}
export const markThreadRead = USE_BACKEND ? markThreadReadServer : markThreadReadMock;
function markThreadReadMock(userId: string) {
  db().set((s) => ({ threads: s.threads.map((t) => (t.userId === userId ? { ...t, unread: 0 } : t)) }));
}

// ---------- Notebooks ----------
// Real mode: REST /api/notebooks (./notebook-server.ts — uploads, server-side extraction, RAG answers with
// citations, quizzes from the sources). Mock mode: the local mock DB + in-browser PDF text and keyword answers.
export const useNotebooks: () => Notebook[] = USE_BACKEND ? useNotebooksServer : useNotebooksMock;
function useNotebooksMock() {
  return useDb((s) => s.notebooks);
}
export const useNotebook: (id: string) => Notebook | undefined = USE_BACKEND ? useNotebookServer : useNotebookMock;
function useNotebookMock(id: string) {
  return useDb((s) => s.notebooks.find((n) => n.id === id));
}
/** false until the notebook can be shown or reported missing (mock: persisted DB hydrated; real: request done). */
export const useNotebookLoaded: (id: string) => boolean = USE_BACKEND ? useNotebookLoadedServer : () => useDbHydrated();
/** Storage used / quota (real mode only; undefined in mock mode). */
export const useNotebookUsage: () => NotebookUsage | undefined = USE_BACKEND ? useNotebookUsageServer : () => undefined;

export const createNotebook: (title: string, subjectId: string) => Promise<string> = USE_BACKEND ? createNotebookServer : createNotebookMock;
async function createNotebookMock(title: string, subjectId: string) {
  const id = `nb-${uid()}`;
  const nb: Notebook = { id, title, subjectId, color: SUBJECT_TREE.find((s) => s.id === subjectId)?.color ?? "#79c04a", visibility: "private", ownerId: ME_ID, sources: [], quizzes: [], updatedAt: Date.now(), collaborators: [] };
  db().set((s) => ({ notebooks: [nb, ...s.notebooks] }));
  return id;
}
/** Copy a catalog notebook into my own (real mode copies its sources; mock creates an empty one). */
export const copyNotebook: (nb: Pick<Notebook, "id" | "title" | "subjectId">) => Promise<string> = USE_BACKEND
  ? (nb) => copyNotebookServer(nb.id)
  : (nb) => createNotebookMock(`${nb.title} (nusxa)`, nb.subjectId);
export const updateNotebook: (id: string, patch: Partial<Notebook>) => void = USE_BACKEND ? updateNotebookServer : updateNotebookMock;
function updateNotebookMock(id: string, patch: Partial<Notebook>) {
  db().set((s) => ({ notebooks: s.notebooks.map((n) => (n.id === id ? { ...n, ...patch, updatedAt: Date.now() } : n)) }));
}
export const deleteNotebook: (id: string) => Promise<void> = USE_BACKEND
  ? deleteNotebookServer
  : async (id) => db().set((s) => ({ notebooks: s.notebooks.filter((n) => n.id !== id) }));

/** Mock-only: adds a source row directly (links; real mode has no link sources yet). */
export function addSource(id: string, source: Omit<Source, "id">) {
  const sid = uid();
  db().set((s) => ({ notebooks: s.notebooks.map((n) => (n.id === id ? { ...n, sources: [...n.sources, { ...source, id: sid }], updatedAt: Date.now() } : n)) }));
  return sid;
}
export const patchSource: (nbId: string, sid: string, patch: Partial<Source>) => void = USE_BACKEND ? patchSourceServer : patchSourceMock;
function patchSourceMock(nbId: string, sid: string, patch: Partial<Source>) {
  db().set((s) => ({
    notebooks: s.notebooks.map((n) => (n.id === nbId ? { ...n, sources: n.sources.map((src) => (src.id === sid ? { ...src, ...patch } : src)) } : n)),
  }));
}
export const removeSource: (nbId: string, sid: string) => void = USE_BACKEND ? removeSourceServer : removeSourceMock;
function removeSourceMock(nbId: string, sid: string) {
  db().set((s) => ({ notebooks: s.notebooks.map((n) => (n.id === nbId ? { ...n, sources: n.sources.filter((src) => src.id !== sid) } : n)) }));
}

/** Files the upload button accepts (real mode: the server extracts PDF / DOCX / TXT / images). */
export const SOURCE_ACCEPT: Record<string, string[]> = USE_BACKEND
  ? {
      "application/pdf": [".pdf"],
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [".docx"],
      "text/plain": [".txt", ".md"],
      "image/png": [".png"],
      "image/jpeg": [".jpg", ".jpeg"],
      "image/webp": [".webp"],
    }
  : { "application/pdf": [".pdf"], "text/plain": [".txt"] };
export const SOURCE_ACCEPT_TEXT = USE_BACKEND ? "PDF, DOCX, TXT yoki rasm" : "Faqat PDF yoki .txt fayl";
export const LINK_SOURCES = !USE_BACKEND;

/** Adds a file as a source. Resolves to the final source (status ready or error); throws with a user message on rejection. */
export const uploadSource: (nbId: string, file: File) => Promise<Source> = USE_BACKEND
  ? async (nbId, file) => {
      try {
        return await uploadSourceServer(nbId, file);
      } catch (e) {
        throw new Error(sourceErrorText(e));
      }
    }
  : uploadSourceMock;
async function uploadSourceMock(nbId: string, file: File): Promise<Source> {
  const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  const sid = addSource(nbId, { name: file.name, kind: isPdf ? "pdf" : "text", pages: 0, status: "processing", included: true });
  try {
    if (isPdf) {
      const { pages, text } = await extractPdfText(file);
      if (!text.trim()) throw new Error("PDF’da matn qatlami topilmadi (skaner qilingan bo‘lishi mumkin).");
      patchSourceMock(nbId, sid, { status: "ready", pages, text });
    } else {
      const text = (await file.text()).slice(0, MAX_SOURCE_CHARS);
      if (!text.trim()) throw new Error("Fayl bo‘sh.");
      patchSourceMock(nbId, sid, { status: "ready", pages: Math.max(1, Math.ceil(text.length / 3000)), text });
    }
  } catch (e) {
    const message = e instanceof Error ? e.message : "Faylni o‘qib bo‘lmadi";
    patchSourceMock(nbId, sid, { status: "error", error: message });
  }
  return db().notebooks.find((n) => n.id === nbId)!.sources.find((s) => s.id === sid)!;
}

export const addTextSource: (nbId: string, name: string, text: string) => Promise<Source> = USE_BACKEND
  ? async (nbId, name, text) => {
      try {
        return await addTextSourceServer(nbId, name, text);
      } catch (e) {
        throw new Error(sourceErrorText(e));
      }
    }
  : async (nbId, name, text) => {
      const src = {
        name: name || `Matn: ${text.trim().slice(0, 32)}…`,
        kind: "text" as const,
        pages: Math.max(1, Math.ceil(text.length / 3000)),
        status: "ready" as const,
        included: true,
        text: text.slice(0, MAX_SOURCE_CHARS),
      };
      return { ...src, id: addSource(nbId, src) };
    };

/** Grounded chat answer from the notebook's included sources. `cite` in parts = 1-based source position. */
export const askNotebook: (nb: Notebook, question: string, kind: PromptKind, tutor: boolean) => Promise<AnswerPart[]> = USE_BACKEND
  ? askNotebookServer
  : async (nb, question, kind, tutor) => {
      await new Promise((r) => setTimeout(r, 650));
      return groundedAnswer(nb, question, kind, tutor);
    };

/** Generates a quiz from the notebook and stores it on it; resolves to the quiz id and how many questions it got. */
export const generateQuiz: (nbId: string, count: number, level?: "easy" | "medium" | "hard") => Promise<{ id: string; count: number }> = USE_BACKEND
  ? generateQuizServer
  : generateQuizMock;
/** Mock: picks platform questions for the notebook's subject. */
async function generateQuizMock(nbId: string, count: number): Promise<{ id: string; count: number }> {
  await new Promise((r) => setTimeout(r, 1800));
  const nb = db().notebooks.find((n) => n.id === nbId)!;
  const pool = [...(QUESTIONS_BY_SUBJECT[nb.subjectId] ?? ALL_QUESTIONS)].sort(() => Math.random() - 0.5).slice(0, count);
  const quiz = { id: `gq-${uid()}`, title: `${nb.title} · ${pool.length} savol`, questionIds: pool.map((q) => q.id), createdAt: Date.now() };
  db().set((s) => ({ notebooks: s.notebooks.map((n) => (n.id === nbId ? { ...n, quizzes: [quiz, ...n.quizzes] } : n)) }));
  return { id: quiz.id, count: pool.length };
}

// ---------- Rooms ----------
// Real mode: list + create via /api/rooms (./rooms-server.ts); the live room screen uses components/room/server-room.tsx.
export const useRooms: () => Room[] = USE_BACKEND ? useRoomsServer : useRoomsMock;
function useRoomsMock() {
  return useDb((s) => s.rooms);
}
export function useRoom(code: string) {
  return useDb((s) => s.rooms.find((r) => r.code === code));
}
export type CreateRoomInput = {
  name: string; type: RoomType; subjectId: string; capacity: number; visibility: "open" | "closed"; topic?: string; scheduledAt?: number | null;
};
/** Creates a room; resolves to its code. */
export const createRoom: (input: CreateRoomInput) => Promise<string> = USE_BACKEND ? createRoomServer : createRoomMock;
async function createRoomMock(input: CreateRoomInput): Promise<string> {
  const code = Math.random().toString(36).slice(2, 8).toUpperCase();
  const { name, type, subjectId, capacity, visibility, scheduledAt } = input; // the mock Room has no topic
  const room: Room = { name, type, subjectId, capacity, visibility, code, memberIds: [ME_ID], hostId: ME_ID, ...(scheduledAt ? { scheduledAt } : {}) };
  db().set((s) => ({ rooms: [room, ...s.rooms] }));
  return code;
}

// ---------- Communities (./communities.ts: real REST or mock DB) & tournaments ----------
export * from "./communities";
export function useTournamentRegs() {
  return useDb((s) => s.tournamentRegs);
}
export function toggleTournament(id: string) {
  db().set((s) => ({
    tournamentRegs: s.tournamentRegs.includes(id) ? s.tournamentRegs.filter((x) => x !== id) : [...s.tournamentRegs, id],
  }));
}

// ---------- Mistakes notebook ----------
export function useMistakes() {
  const mistakes = useDb((s) => s.mistakes);
  return useMemo(
    () => mistakes.map((m) => ({ ...m, question: questionById(m.questionId)! })).filter((m) => m.question),
    [mistakes],
  );
}
/** Spaced repetition: correct → next step (1-3-7-14-30 days), wrong → back to step 0. */
export function reviewMistake(questionId: string, correct: boolean) {
  db().set((s) => ({
    mistakes: s.mistakes.map((m) => {
      if (m.questionId !== questionId) return m;
      const step = correct ? Math.min(REVIEW_STEPS.length - 1, m.step + 1) : 0;
      const mastered = correct && m.step >= 2;
      return { ...m, step, mastered, nextReviewAt: Date.now() + REVIEW_STEPS[step] * 86_400_000 };
    }),
  }));
}
export function addMistakes(questionIds: string[], source: "duel" | "test" | "room") {
  db().set((s) => {
    const have = new Set(s.mistakes.map((m) => m.questionId));
    const fresh = questionIds.filter((id) => !have.has(id)).map((questionId) => ({ questionId, source, addedAt: Date.now(), nextReviewAt: Date.now() + 86_400_000, step: 0, mastered: false }));
    return { mistakes: [...fresh, ...s.mistakes] };
  });
}

// ---------- Notifications ----------
// Real mode: /api/notifications + live `notification.new` (./social-server.ts).
export const useNotifications = USE_BACKEND ? useNotificationsServer : useNotificationsMock;
function useNotificationsMock() {
  return useDb((s) => s.notifications);
}
export const markAllRead = USE_BACKEND ? markAllReadServer : markAllReadMock;
function markAllReadMock() {
  db().set((s) => ({ notifications: s.notifications.map((n) => ({ ...n, read: true })) }));
}

/** Badge counters for the shell: unread messages and unread notifications. */
export const useUnreadCounts: () => { messages: number; notifications: number } = USE_BACKEND ? useUnreadServer : useUnreadMock;
function useUnreadMock() {
  const threads = useDb((s) => s.threads);
  const notifications = useDb((s) => s.notifications);
  return useMemo(
    () => ({ messages: threads.reduce((n, t) => n + t.unread, 0), notifications: notifications.filter((n) => !n.read).length }),
    [threads, notifications],
  );
}

// ---------- Review comments ----------
export function useComments(duelId: string, questionId: string) {
  const all = useDb((s) => s.comments);
  return useMemo(() => all.filter((c) => c.duelId === duelId && c.questionId === questionId), [all, duelId, questionId]);
}
export function addComment(duelId: string, questionId: string, text: string) {
  db().set((s) => ({ comments: [...s.comments, { id: uid(), duelId, questionId, userId: ME_ID, text: filterProfanity(text), at: Date.now() }] }));
}

// ---------- Reports / moderation ----------
/** Real mode: POST /reports (moderation queue, ./moderation-server.ts). `context: "chat"` = reported from a DM thread. */
export function report(target: string, targetType: "question" | "user" | "room" | "room_message", reason: string, context?: "chat") {
  if (USE_BACKEND) return void reportServer(target, targetType, reason, context, reportCategory(reason));
  db().set((s) => ({ reports: [{ id: uid(), reporterId: ME_ID, target, targetType: targetType === "room_message" ? "room" : targetType, reason, at: Date.now(), status: "open" }, ...s.reports] }));
}
/** Reason text → report category; child-safety categories go to the top of the moderation queue (PRD §5.4). */
export function reportCategory(reason: string): "spam" | "harassment" | "sexual" | "selfharm" | "threat" | "cheating" | "wrong_answer" | "other" {
  const r = reason.toLowerCase();
  if (/qo‘rqit|tahdid/.test(r)) return "threat";
  if (/haqorat|so‘kin|bezori|kamsit/.test(r)) return "harassment";
  if (/odobsiz|18\+|jinsiy|shaxsiy ma’lumot|noo‘rin/.test(r)) return "sexual";
  if (/o‘ziga zarar|o‘z joniga/.test(r)) return "selfharm";
  if (/spam/.test(r)) return "spam";
  if (/cheat|firibgar/.test(r)) return "cheating";
  if (/noto‘g‘ri|tushunarsiz|imlo|takror/.test(r)) return "wrong_answer";
  return "other";
}
export function useReports() {
  return useDb((s) => s.reports);
}
export function resolveReport(id: string, status: "resolved" | "rejected") {
  db().set((s) => ({ reports: s.reports.map((r) => (r.id === id ? { ...r, status } : r)) }));
}
export function usePending() {
  return useDb((s) => s.pending);
}
export function decidePending(id: string) {
  db().set((s) => ({ pending: s.pending.filter((p) => p.id !== id) }));
}

// ---------- Teacher classes + assignments (PRD §8.8): ./teacher.ts (real: ./teacher-server.ts) ----------
export * from "./teacher";

// ---------- Settings ----------
export function usePrivacy() {
  return useDb((s) => s.privacy);
}
export function setPrivacy(key: string, value: string | boolean) {
  db().set((s) => ({ privacy: { ...s.privacy, [key]: value } }));
}

// ---------- Formatting ----------
export function timeAgo(at: number, now = Date.now()) {
  const m = Math.round((now - at) / 60_000);
  if (m < 1) return "hozir";
  if (m < 60) return `${m} daq. oldin`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} soat oldin`;
  const d = Math.round(h / 24);
  return d === 1 ? "kecha" : `${d} kun oldin`;
}
export function timeUntil(at: number, now = Date.now()) {
  const m = Math.round((at - now) / 60_000);
  if (m <= 0) return "hozir";
  if (m < 60) return `${m} daqiqadan so‘ng`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} soatdan so‘ng`;
  return `${Math.round(h / 24)} kundan so‘ng`;
}
