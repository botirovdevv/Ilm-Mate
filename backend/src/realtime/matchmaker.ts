// Matchmaking queue (PRD §4.4). In-memory; move to Redis sorted sets when running >1 server instance.
import type { Server } from "socket.io";
import type { ClientToServerEvents, QueueJoinPayload, ServerToClientEvents } from "../contract/events.js";
import type { DuelMode } from "../contract/domain.js";
import { Duel } from "./duel.js";
import { getRating, pickBot, pickQuestions, playerSummary } from "./data.js";

type IO = Server<ClientToServerEvents, ServerToClientEvents>;

interface Entry {
  userId: string;
  key: string;
  join: QueueJoinPayload;
  rating: number;
  joinedAt: number;
}

const TICK_MS = 1000;
const BOT_AFTER_MS = 25_000;
const rangeFor = (waitedMs: number) => Math.min(400, 75 + Math.floor(waitedMs / 5000) * 50);

export class Matchmaker {
  private queue = new Map<string, Entry>(); // by userId
  private busy = new Set<string>();

  constructor(private io: IO) {
    setInterval(() => void this.tick(), TICK_MS).unref();
  }

  async join(userId: string, join: QueueJoinPayload) {
    const mode = (join.mode === "daily" ? "rapid" : join.mode) as DuelMode;
    if (join.vsBot) return this.startBot(userId, { ...join, mode });
    const r = await getRating(userId, join.subjectId, mode);
    this.queue.set(userId, {
      userId,
      key: `${join.subjectId}|${mode}|${join.language}|${join.rated ? "r" : "u"}`,
      join: { ...join, mode },
      rating: r.rating,
      joinedAt: Date.now(),
    });
  }

  leave(userId: string) {
    this.queue.delete(userId);
  }

  size() {
    return this.queue.size;
  }

  private async tick() {
    const now = Date.now();
    const entries = [...this.queue.values()].sort((a, b) => a.joinedAt - b.joinedAt);
    const used = new Set<string>();
    for (const a of entries) {
      if (used.has(a.userId)) continue;
      const range = rangeFor(now - a.joinedAt);
      const b = entries.find((x) => x.userId !== a.userId && !used.has(x.userId) && x.key === a.key && Math.abs(x.rating - a.rating) <= Math.max(range, rangeFor(now - x.joinedAt)));
      if (b) {
        used.add(a.userId).add(b.userId);
        this.queue.delete(a.userId);
        this.queue.delete(b.userId);
        void this.startHuman(a, b);
      } else if (now - a.joinedAt > BOT_AFTER_MS) {
        used.add(a.userId);
        this.queue.delete(a.userId);
        void this.startBot(a.userId, a.join);
      }
    }
  }

  private async startHuman(a: Entry, b: Entry) {
    const mode = a.join.mode as DuelMode;
    try {
      const [pa, pb] = await Promise.all([playerSummary(a.userId, a.join.subjectId, mode), playerSummary(b.userId, b.join.subjectId, mode)]);
      const qs = await pickQuestions(a.join.subjectId, (pa.rating + pb.rating) / 2, cfgCount(mode), [a.userId, b.userId]);
      await new Duel(this.io, mode, a.join.subjectId, a.join.rated, "quick", pa, pb, qs).start();
    } catch (e) {
      console.error("startHuman failed", e);
    }
  }

  private async startBot(userId: string, join: QueueJoinPayload) {
    const mode = join.mode as DuelMode;
    try {
      const human = await playerSummary(userId, join.subjectId, mode);
      const bot = await pickBot(join.subjectId, mode, human.rating);
      const botSummary = await playerSummary(bot.id, join.subjectId, mode);
      const qs = await pickQuestions(join.subjectId, (human.rating + botSummary.rating) / 2, cfgCount(mode), [userId]);
      // Bot duels are always unrated (PRD §4.1.6).
      await new Duel(this.io, mode, join.subjectId, false, "bot", human, botSummary, qs).start();
    } catch (e) {
      console.error("startBot failed", e);
    }
  }
}

const cfgCount = (mode: DuelMode) => ({ bullet: 5, blitz: 7, rapid: 10, daily: 10 })[mode];
