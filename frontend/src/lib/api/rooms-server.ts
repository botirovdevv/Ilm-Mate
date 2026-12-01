"use client";

/**
 * Study rooms on the real backend (NEXT_PUBLIC_USE_MOCK=0) — REST /api/rooms (backend/CLAUDE.md "Study rooms").
 * `lib/api/index.ts` picks these or the mock versions once at module load. List rows are mapped to the mock
 * `Room` shape (my id → ME_ID, public/private → open/closed) so the rooms list screen is unchanged; the live room
 * screen (components/room/server-room.tsx) works with `RoomInfo` directly.
 */
import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { io } from "socket.io-client";
import { API_URL, ApiError, apiGet, apiPost, apiRequest, ensureLogin, getToken } from "@/lib/backend";
import { getQueryClient } from "@/lib/query-client";
import { ME_ID, type MockUser } from "@/mocks/db/users";
import type { Room, RoomType } from "@/mocks/db/world";
import type {
  RoomCreatePayload, RoomInfo, RoomKickedPayload, RoomMemberInfo, RoomMessage, RoomModeratePayload, RoomsConfig, RoomTokenResponse,
} from "@/lib/types/events";

const KEYS = {
  list: ["rooms"] as const,
  config: ["rooms", "config"] as const,
};
const qc = () => getQueryClient();

/** My server user id (JWT `sub`). */
export function myServerId(): string | null {
  const t = getToken();
  if (!t) return null;
  try {
    return (JSON.parse(atob(t.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))) as { sub?: string }).sub ?? null;
  } catch {
    return null;
  }
}
const local = (id: string, me: string | null) => (id === me ? ME_ID : id);

export function toMockRoom(r: RoomInfo, me = myServerId()): Room {
  return {
    code: r.code,
    name: r.name,
    type: r.type,
    subjectId: r.subjectId,
    capacity: r.capacity,
    memberIds: r.members.map((m) => local(m.id, me)),
    hostId: local(r.host.id, me),
    visibility: r.visibility === "private" ? "closed" : "open",
    ...(r.scheduledAt ? { scheduledAt: r.scheduledAt } : {}),
  };
}

/** Room member → the MockUser shape the room components (tiles, side panel, quiz) render. */
export function memberToUser(m: RoomMemberInfo, me = myServerId()): MockUser {
  return {
    id: local(m.id, me),
    username: m.username,
    name: m.name,
    avatarColor: m.avatarColor,
    region: "",
    school: "",
    joined: "",
    ratings: {},
    xp: 0,
    weeklyXp: 0,
    streak: 0,
    league: "Bronza",
    online: "room",
    lastSeen: "hozir",
    role: "student",
    isMe: m.id === me || undefined,
  };
}

// ---------- List screen (mock-compatible hooks) ----------
export function useRoomsServer(): Room[] {
  const { data } = useQuery({ queryKey: KEYS.list, queryFn: () => apiGet<RoomInfo[]>("/rooms"), staleTime: 10_000, refetchInterval: 30_000 });
  return data ? data.map((r) => toMockRoom(r)) : EMPTY;
}
const EMPTY: Room[] = [];

export async function createRoomServer(input: {
  name: string; type: RoomType; subjectId: string; capacity: number; visibility: "open" | "closed"; topic?: string; scheduledAt?: number | null;
}): Promise<string> {
  const body: RoomCreatePayload = {
    name: input.name,
    type: input.type,
    subjectId: input.subjectId,
    capacity: input.capacity,
    visibility: input.visibility === "closed" ? "private" : "public",
    ...(input.topic ? { topic: input.topic } : {}),
    ...(input.scheduledAt ? { scheduledAt: input.scheduledAt } : {}),
  };
  const r = await apiPost<RoomInfo>("/rooms", body);
  void qc().invalidateQueries({ queryKey: KEYS.list });
  return r.code;
}

// ---------- Live room ----------
export function useRoomsConfig(): RoomsConfig | undefined {
  const { data } = useQuery({ queryKey: KEYS.config, queryFn: () => apiGet<RoomsConfig>("/rooms/config"), staleTime: 5 * 60_000 });
  return data;
}

export const joinRoomServer = (code: string) => apiPost<RoomInfo>(`/rooms/${encodeURIComponent(code)}/join`, {});
export const roomMessagesServer = (code: string) =>
  apiGet<{ messages: RoomMessage[]; hasMore: boolean }>(`/rooms/${encodeURIComponent(code)}/messages?limit=50`);
export const sendRoomMessageServer = (code: string, text: string) => apiPost<RoomMessage>(`/rooms/${encodeURIComponent(code)}/messages`, { text });
export const roomTokenServer = (code: string) => apiPost<RoomTokenResponse>(`/rooms/${encodeURIComponent(code)}/token`, {});
export const moderateRoomServer = (code: string, userId: string, action: RoomModeratePayload["action"]) =>
  apiPost<RoomInfo>(`/rooms/${encodeURIComponent(code)}/members/${encodeURIComponent(userId)}`, { action });
export const updateRoomServer = (code: string, patch: { type?: RoomType; name?: string; topic?: string | null }) =>
  apiRequest<RoomInfo>("PATCH", `/rooms/${encodeURIComponent(code)}`, patch);
export async function closeRoomServer(code: string) {
  await apiRequest("DELETE", `/rooms/${encodeURIComponent(code)}`);
  void qc().invalidateQueries({ queryKey: KEYS.list });
}

/** Leaves the room. `keepalive` also works while the tab is closing (pagehide). */
export function leaveRoomServer(code: string, keepalive = false) {
  const token = getToken();
  if (!token) return Promise.resolve();
  void qc().invalidateQueries({ queryKey: KEYS.list });
  return fetch(`${API_URL}/rooms/${encodeURIComponent(code)}/leave`, {
    method: "POST",
    keepalive,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: "{}",
  }).then(
    () => undefined,
    () => undefined,
  );
}

export const roomErrorText = (e: unknown): string => {
  const code = e instanceof ApiError ? e.body.error : undefined;
  switch (code) {
    case "room_full": return "Room to‘lgan";
    case "kicked": return "Siz bu room’dan chiqarilgansiz";
    case "closed": return "Room yopilgan";
    case "not_found": return "Room topilmadi";
    case "too_many_messages": return "Juda tez yozyapsiz";
    case "too_many_rooms": return "Ochiq room’laringiz juda ko‘p (10 ta)";
    case "forbidden": return "Ruxsat yo‘q";
    default: return "Xatolik yuz berdi";
  }
};

/**
 * Live room events over Socket.IO (one socket while the room screen is open): `room.updated` for this room,
 * `room.message`, `room.kicked`. Events go to the user's own Socket.IO room, so any tab gets them.
 */
export function useRoomEvents(
  roomId: string | null,
  on: { updated: (r: RoomInfo) => void; message: (m: RoomMessage) => void; kicked: (p: RoomKickedPayload) => void; reconnect: () => void },
) {
  const handlers = useRef(on);
  useEffect(() => {
    handlers.current = on;
  });
  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_SOCKET_URL;
    if (!roomId || !url) return;
    let closed = false;
    let off = () => {};
    void ensureLogin()
      .then((token) => {
        if (closed) return;
        const s = io(url, { transports: ["websocket"], auth: { token } });
        s.on("room.updated", (r: RoomInfo) => r.id === roomId && handlers.current.updated(r));
        s.on("room.message", (m: RoomMessage) => m.roomId === roomId && handlers.current.message(m));
        s.on("room.kicked", (p: RoomKickedPayload) => p.roomId === roomId && handlers.current.kicked(p));
        s.io.on("reconnect", () => handlers.current.reconnect());
        off = () => s.disconnect();
      })
      .catch(() => {});
    return () => {
      closed = true;
      off();
    };
  }, [roomId]);
}
