// Rematch after `duel.end` (PRD §4.1.4). In-memory, keyed by the finished duel id.
// Human vs human: request → the other side gets `rematch.offered` → accept (or both request) starts a new duel.
// Vs a bot: the bot accepts at once.
import type { Server } from "socket.io";
import type { ClientToServerEvents, RematchDeclinedPayload, ServerToClientEvents } from "../contract/events.js";
import { activeDuels, Duel, finishedDuels, isBusy, userRoom, type FinishedDuel } from "./duel.js";
import { notifyRematchMissed } from "../social/notifications.js";

type IO = Server<ClientToServerEvents, ServerToClientEvents>;

export class Rematches {
  constructor(private io: IO) {}

  private online(userId: string) {
    return (this.io.sockets.adapter.rooms.get(userRoom(userId))?.size ?? 0) > 0;
  }

  private declined(userId: string, duelId: string, reason: RematchDeclinedPayload["reason"]) {
    this.io.to(userRoom(userId)).emit("rematch.declined", { duelId, reason });
  }

  /** `rematch.request` and `rematch.accept` share this: if the other side already asked, the rematch starts. */
  request(userId: string, duelId: string) {
    const f = finishedDuels.get(duelId);
    const seat = f ? f.players.findIndex((p) => p.id === userId) : -1;
    if (!f || seat < 0) return this.declined(userId, duelId, "unavailable");
    if (f.rematchDuelId) {
      // Already started (e.g. double click): re-sync the new duel instead.
      const live = activeDuels.get(userId);
      return live && live.id === f.rematchDuelId ? live.resync(userId) : this.declined(userId, duelId, "unavailable");
    }
    if (Date.now() > f.expiresAt) return this.declined(userId, duelId, "expired");
    const me = f.players[seat];
    const other = f.players[1 - seat];
    if (other.isBot || f.requested.has(other.id)) return void this.start(f);
    if (f.requested.has(userId)) return; // already waiting
    if (isBusy(other.id) || !this.online(other.id)) {
      // The opponent can't answer now (offline or already in another duel): leave them a notification.
      this.missed(other.id, f, me.id);
      return this.declined(userId, duelId, "unavailable");
    }
    f.requested.add(userId);
    this.io.to(userRoom(other.id)).emit("rematch.offered", { duelId, from: me });
    setTimeout(() => {
      if (f.requested.delete(userId) && !f.rematchDuelId) {
        this.declined(userId, duelId, "expired");
        this.missed(other.id, f, me.id);
      }
    }, Math.max(0, f.expiresAt - Date.now())).unref();
  }

  /** One "rematch missed" notification per (duel, requester → opponent). */
  private missedSent = new Set<string>();
  private missed(to: string, f: FinishedDuel, fromId: string) {
    const key = `${f.id}:${fromId}`;
    if (this.missedSent.has(key)) return;
    this.missedSent.add(key);
    setTimeout(() => this.missedSent.delete(key), 10 * 60_000).unref();
    const from = f.players.find((p) => p.id === fromId)!;
    void notifyRematchMissed(to, from, f.subjectId, f.mode).catch((e) => console.error("rematch_missed notification", e));
  }

  decline(userId: string, duelId: string) {
    const f = finishedDuels.get(duelId);
    const other = f?.players.find((p) => p.id !== userId);
    if (!f || !other || !f.players.some((p) => p.id === userId)) return;
    if (f.requested.delete(other.id)) this.declined(other.id, duelId, "declined");
  }

  private async start(f: FinishedDuel) {
    if (f.starting || f.rematchDuelId) return;
    const humans = f.players.filter((p) => !p.isBot);
    if (humans.some((p) => isBusy(p.id))) {
      f.requested.clear();
      humans.forEach((p) => this.declined(p.id, f.id, "unavailable"));
      return;
    }
    f.starting = true;
    f.requested.clear();
    try {
      // Swap seats so the "first" player alternates; the bot stays the bot (always unrated).
      const [a, b] = f.players[1].isBot ? f.players : [f.players[1], f.players[0]];
      const duel = await Duel.launch(this.io, { mode: f.mode, subjectId: f.subjectId, rated: f.rated, source: f.source, a: a.id, b: b.id });
      f.rematchDuelId = duel.id;
    } catch (e) {
      console.error("rematch failed", e);
      humans.forEach((p) => this.declined(p.id, f.id, "unavailable"));
    } finally {
      f.starting = false;
    }
  }
}
