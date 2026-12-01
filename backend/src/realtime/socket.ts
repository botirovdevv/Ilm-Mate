// Socket.IO wiring: auth handshake, per-user rooms, duel events (PRD §9.3).
import type { Server as HttpServer } from "node:http";
import { Server } from "socket.io";
import type { ClientToServerEvents, ServerToClientEvents } from "../contract/events.js";
import { corsOrigins } from "../config.js";
import { verifyToken } from "../auth.js";
import { activeBan } from "../moderation/bans.js";
import { activeDuels, userRoom } from "./duel.js";
import { Matchmaker } from "./matchmaker.js";
import { Rematches } from "./rematch.js";
import { Challenges } from "./challenges.js";
import { setHub } from "./hub.js";

export function createRealtime(http: HttpServer) {
  const io = new Server<ClientToServerEvents, ServerToClientEvents>(http, {
    cors: { origin: corsOrigins, credentials: true },
  });
  setHub(io);
  const mm = new Matchmaker(io);
  const rematches = new Rematches(io);
  const challenges = new Challenges(io, mm);

  io.use((socket, next) => {
    const token = (socket.handshake.auth as { token?: string })?.token;
    const user = token ? verifyToken(token) : null;
    if (!user) return next(new Error("unauthorized"));
    if (activeBan(user.id)) return next(new Error("banned"));
    socket.data.user = user;
    next();
  });

  io.on("connection", (socket) => {
    const user = socket.data.user as { id: string; username: string };
    void socket.join(userRoom(user.id));

    socket.on("queue.join", (p) => {
      const live = activeDuels.get(user.id);
      // Refresh / second tab: re-sync the running duel instead of queueing again.
      if (live) return live.resync(user.id);
      void mm.join(user.id, p);
    });
    socket.on("queue.leave", () => {
      mm.leave(user.id);
      challenges.leave(user.id);
    });
    socket.on("rematch.request", (p) => typeof p?.duelId === "string" && rematches.request(user.id, p.duelId));
    socket.on("rematch.accept", (p) => typeof p?.duelId === "string" && rematches.request(user.id, p.duelId));
    socket.on("rematch.decline", (p) => typeof p?.duelId === "string" && rematches.decline(user.id, p.duelId));
    socket.on("challenge.wait", (p) => {
      const live = activeDuels.get(user.id);
      if (live) return live.resync(user.id);
      if (typeof p?.code === "string") void challenges.wait(user.id, p.code).catch((e) => console.error("challenge.wait", e));
    });
    socket.on("challenge.accept", (p) => {
      const live = activeDuels.get(user.id);
      if (live) return live.resync(user.id);
      if (typeof p?.code === "string") void challenges.accept(user.id, p.code).catch((e) => console.error("challenge.accept", e));
    });
    socket.on("answer.submit", (p) => activeDuels.get(user.id)?.submit(user.id, p));
    socket.on("reaction.send", (p) => activeDuels.get(user.id)?.react(user.id, p.code));
    socket.on("client.focus_lost", () => activeDuels.get(user.id)?.focusLost(user.id));
    socket.on("duel.resign", () => activeDuels.get(user.id)?.resign(user.id));
    socket.on("disconnect", () => {
      // Keep the duel running (PRD §4.12: 30 s grace); only drop from the queue.
      if ((io.sockets.adapter.rooms.get(userRoom(user.id))?.size ?? 0) === 0) {
        mm.leave(user.id);
        challenges.leave(user.id);
      }
    });
  });

  return { io, mm, rematches, challenges };
}
