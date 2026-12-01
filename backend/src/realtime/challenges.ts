// Friend challenge via link `/d/:code` (PRD §4.1.3).
// REST creates the challenge (routes/api.ts); the challenger then waits on the duel page (`challenge.wait`)
// and the friend's `challenge.accept` puts both into one duel. Codes are single use and expire.
import { randomInt } from "node:crypto";
import type { Server } from "socket.io";
import { and, eq, gt } from "drizzle-orm";
import { db, schema } from "../db/index.js";
import { MODE_CONFIG, type DuelMode } from "../contract/domain.js";
import type { ChallengeErrorReason, ChallengeInfo, ChallengeStatus, ClientToServerEvents, ServerToClientEvents } from "../contract/events.js";
import { Duel, isBusy, userRoom } from "./duel.js";
import { playerSummary } from "./data.js";
import type { Matchmaker } from "./matchmaker.js";

type IO = Server<ClientToServerEvents, ServerToClientEvents>;
type Row = typeof schema.challenges.$inferSelect;

export const CHALLENGE_TTL_MS = 60 * 60 * 1000; // 1 hour
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O/1/I/L
const newCode = () => Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
export const normalizeCode = (code: string) => code.trim().toUpperCase();

export function statusOf(row: Row): ChallengeStatus {
  if (row.status !== "open") return row.status;
  return row.expiresAt.getTime() < Date.now() ? "expired" : "open";
}

export async function findChallenge(code: string) {
  return db.query.challenges.findFirst({ where: eq(schema.challenges.code, normalizeCode(code)) });
}

export async function createChallenge(creatorId: string, subjectId: string, mode: DuelMode, rated: boolean) {
  for (let i = 0; i < 5; i++) {
    const [row] = await db
      .insert(schema.challenges)
      .values({ code: newCode(), creatorId, subjectId, mode, rated, expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS) })
      .onConflictDoNothing()
      .returning();
    if (row) return row;
  }
  throw new Error("could not allocate a challenge code");
}

export async function challengeInfo(row: Row, viewerId?: string): Promise<ChallengeInfo> {
  const mode = row.mode as DuelMode;
  return {
    code: row.code,
    subjectId: row.subjectId,
    mode,
    rated: row.rated,
    totalQuestions: MODE_CONFIG[mode].questions,
    status: statusOf(row),
    expiresAt: row.expiresAt.getTime(),
    from: await playerSummary(row.creatorId, row.subjectId, mode),
    isMine: viewerId === row.creatorId,
  };
}

const errorFor = (s: ChallengeStatus): ChallengeErrorReason => (s === "accepted" ? "used" : s === "cancelled" ? "cancelled" : "expired");

export class Challenges {
  /** code → challenger user id, while the challenger has the waiting screen open. */
  private waiting = new Map<string, string>();

  constructor(
    private io: IO,
    private mm: Matchmaker,
  ) {}

  private fail(userId: string, code: string, reason: ChallengeErrorReason) {
    this.io.to(userRoom(userId)).emit("challenge.error", { code, reason });
  }

  private online(userId: string) {
    return (this.io.sockets.adapter.rooms.get(userRoom(userId))?.size ?? 0) > 0;
  }

  /** The challenger waits for the friend to open the link. */
  async wait(userId: string, rawCode: string) {
    const code = normalizeCode(rawCode);
    const row = await findChallenge(code);
    if (!row) return this.fail(userId, code, "not_found");
    if (row.creatorId !== userId) return this.fail(userId, code, "not_owner");
    const s = statusOf(row);
    if (s !== "open") return this.fail(userId, code, errorFor(s));
    this.mm.leave(userId);
    this.waiting.set(code, userId);
  }

  /** The friend accepts: both players are put into one duel. */
  async accept(userId: string, rawCode: string) {
    const code = normalizeCode(rawCode);
    const row = await findChallenge(code);
    if (!row) return this.fail(userId, code, "not_found");
    if (row.creatorId === userId) return this.fail(userId, code, "own");
    const s = statusOf(row);
    if (s !== "open") return this.fail(userId, code, errorFor(s));
    const host = row.creatorId;
    if (this.waiting.get(code) !== host || !this.online(host)) return this.fail(userId, code, "host_offline");
    if (isBusy(host) || isBusy(userId)) return this.fail(userId, code, "busy");

    // Claim the code atomically: only one friend can use it.
    const [claimed] = await db
      .update(schema.challenges)
      .set({ status: "accepted", acceptedBy: userId })
      .where(and(eq(schema.challenges.code, code), eq(schema.challenges.status, "open"), gt(schema.challenges.expiresAt, new Date())))
      .returning();
    if (!claimed) return this.fail(userId, code, "used");
    this.waiting.delete(code);
    this.mm.leave(host);
    this.mm.leave(userId);
    try {
      const duel = await Duel.launch(this.io, { mode: row.mode as DuelMode, subjectId: row.subjectId, rated: row.rated, source: "link", a: host, b: userId });
      await db.update(schema.challenges).set({ duelId: duel.id }).where(eq(schema.challenges.code, code));
    } catch (e) {
      console.error("challenge duel failed", e);
      await db.update(schema.challenges).set({ status: "open", acceptedBy: null }).where(eq(schema.challenges.code, code));
      this.waiting.set(code, host);
      this.fail(userId, code, "busy");
    }
  }

  /** Challenger left the waiting screen (cancel button or all tabs closed). */
  leave(userId: string) {
    for (const [code, host] of this.waiting) if (host === userId) this.waiting.delete(code);
  }
}
