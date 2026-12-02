// Lets REST handlers and services push Socket.IO events to a user's tabs (room `user:<id>`).
import type { Server } from "socket.io";
import type { ClientToServerEvents, ServerToClientEvents } from "../contract/events.js";

type IO = Server<ClientToServerEvents, ServerToClientEvents>;

let io: IO | null = null;

export const userRoom = (userId: string) => `user:${userId}`;

export function setHub(server: IO) {
  io = server;
}

export function emitToUser<E extends keyof ServerToClientEvents>(userId: string, event: E, ...args: Parameters<ServerToClientEvents[E]>) {
  (io?.to(userRoom(userId)).emit as ((e: string, ...a: unknown[]) => void) | undefined)?.(event, ...args);
}

/** True when the user has at least one connected socket (any tab). */
export function isOnline(userId: string) {
  return (io?.sockets.adapter.rooms.get(userRoom(userId))?.size ?? 0) > 0;
}

/** Drops every socket of the user (e.g. right after a moderator bans them; the handshake then refuses them). */
export function disconnectUser(userId: string) {
  io?.in(userRoom(userId)).disconnectSockets(true);
}

/** The Socket.IO server (null before start-up) — for services that launch duels outside a socket handler. */
export const getIo = () => io;
