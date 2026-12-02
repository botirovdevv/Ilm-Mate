// Tournament engine: a job starts tournaments, pairs games (live duels, `source: "tournament"`), records results,
// finishes tournaments (ranks + prize XP), and pushes `tournament.updated` to everyone watching a tournament.
// In-memory parts (watchers, per-tournament locks) assume one server instance, like the matchmaker.
import { SUBJECTS } from "../lib/subjects.js";
import type { Server, Socket } from "socket.io";
import { and, asc, eq, inArray, isNull, lte, or } from "drizzle-orm";
import { db, schema } from "../db/index.js";
import { config } from "../config.js";
import type { ClientToServerEvents, ServerToClientEvents, TournamentUser } from "../contract/events.js";
import type { DuelMode } from "../contract/domain.js";
import { activeDuels, Duel, isBusy, type DuelEndInfo } from "../realtime/duel.js";
import { emitToUser, isOnline } from "../realtime/hub.js";
import type { Matchmaker } from "../realtime/matchmaker.js";
import { awardXp } from "../leagues/leagues.js";
import { awardBadge, BADGE_CHAMPION } from "../badges/badges.js";
import { notifyTournament, subjectName, type TournamentNotice } from "../social/notifications.js";
import { arenaPairings, knockoutState, nextPow2, pointsFor, swissPairings, type GameLite } from "./pairing.js";
import { endsAtOf, orderPlayers, toInfos, toLite, tournamentDetail, type GRow, type PRow, type TRow } from "./tournaments.js";

type IO = Server<ClientToServerEvents, ServerToClientEvents>;
const T = schema.tournaments;
const P = schema.tournamentPlayers;
const G = schema.tournamentGames;

let io: IO | null = null;
let mm: Matchmaker | null = null;
export const tournamentRoom = (id: string) => `tournament:${id}`;

// ---------------------------------------------------------------- watchers (arena presence)

/** tournament id → user id → open sockets watching it. In a live arena, watching = ready to be paired. */
const watchers = new Map<string, Map<string, number>>();
const isWatching = (tid: string, userId: string) => (watchers.get(tid)?.get(userId) ?? 0) > 0;

function watch(socket: Socket<ClientToServerEvents, ServerToClientEvents>, userId: string, tid: string) {
  const mine = (socket.data.tournaments ??= new Set<string>()) as Set<string>;
  if (mine.has(tid)) return;
  mine.add(tid);
  void socket.join(tournamentRoom(tid));
  const m = watchers.get(tid) ?? new Map<string, number>();
  m.set(userId, (m.get(userId) ?? 0) + 1);
  watchers.set(tid, m);
}
function unwatch(socket: Socket<ClientToServerEvents, ServerToClientEvents>, userId: string, tid: string) {
  const mine = socket.data.tournaments as Set<string> | undefined;
  if (!mine?.delete(tid)) return;
  void socket.leave(tournamentRoom(tid));
  const m = watchers.get(tid);
  if (!m) return;
  const n = (m.get(userId) ?? 1) - 1;
  if (n <= 0) m.delete(userId);
  else m.set(userId, n);
  if (!m.size) watchers.delete(tid);
}

// ---------------------------------------------------------------- locks + broadcast

const chains = new Map<string, Promise<unknown>>();
/** Runs `fn` after every earlier job of the same tournament (one writer per tournament). */
function withLock<R>(tid: string, fn: () => Promise<R>): Promise<R> {
  const prev = chains.get(tid) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  const tail = next.catch(() => {});
  chains.set(tid, tail);
  void tail.then(() => chains.get(tid) === tail && chains.delete(tid));
  return next;
}

const pendingBroadcast = new Map<string, NodeJS.Timeout>();
/** Debounced `tournament.updated` to every socket watching it, each with its own viewer fields. */
export function broadcast(tid: string) {
  if (!io || pendingBroadcast.has(tid)) return;
  pendingBroadcast.set(
    tid,
    setTimeout(() => {
      pendingBroadcast.delete(tid);
      void sendUpdate(tid).catch((e) => console.error("tournament broadcast", e));
    }, 250),
  );
}
async function sendUpdate(tid: string) {
  if (!io) return;
  const sockets = await io.in(tournamentRoom(tid)).fetchSockets();
  if (!sockets.length) return;
  const base = await tournamentDetail(tid);
  const row = await db.query.tournaments.findFirst({ where: eq(T.id, tid) });
  if (!row) return;
  const viewers = new Map<string, Awaited<ReturnType<typeof toInfos>>[number]>();
  for (const s of sockets) {
    const uid = (s.data.user as { id: string }).id;
    if (!viewers.has(uid)) viewers.set(uid, (await toInfos([row], uid))[0]);
    const v = viewers.get(uid)!;
    s.emit("tournament.updated", { ...base, registered: v.registered, canManage: v.canManage, myRating: v.myRating, joinBlock: v.joinBlock });
  }
}

/** Process one tournament now (after a join, a finished game, …). */
export function kick(tid: string) {
  void withLock(tid, () => processOne(tid)).catch((e) => console.error("tournament", tid, e));
}

// ---------------------------------------------------------------- notifications

async function notifyAll(t: TRow, userIds: string[], e: TournamentNotice) {
  for (const u of userIds) await notifyTournament(u, t, e).catch((err) => console.error("tournament notification", err));
}

// ---------------------------------------------------------------- the job

async function processOne(tid: string) {
  const t = await db.query.tournaments.findFirst({ where: eq(T.id, tid) });
  if (!t) return;
  const now = Date.now();
  if (t.status === "upcoming") {
    const left = t.startsAt.getTime() - now;
    if (left <= 0) return start(t);
    if (!t.remindedAt && left <= config.TOURNEY_REMIND_MIN * 60_000 && left > 30_000) {
      const [claimed] = await db.update(T).set({ remindedAt: new Date() }).where(and(eq(T.id, t.id), isNull(T.remindedAt))).returning();
      if (claimed) {
        const ps = await db.select({ userId: P.userId }).from(P).where(eq(P.tournamentId, t.id));
        await notifyAll(t, ps.map((p) => p.userId), { kind: "soon", minutes: Math.max(1, Math.round(left / 60_000)) });
      }
    }
    return;
  }
  if (t.status !== "live") return;
  if (t.format === "arena") return runArena(t);
  if (t.format === "swiss") return runSwiss(t);
  return runKnockout(t);
}

async function start(t: TRow) {
  const players = await db.select().from(P).where(eq(P.tournamentId, t.id));
  const active = players.filter((p) => !p.withdrawn);
  if (active.length < 2) {
    const [row] = await db.update(T).set({ status: "cancelled", endedAt: new Date() }).where(and(eq(T.id, t.id), eq(T.status, "upcoming"))).returning();
    if (row) await notifyAll(row, players.map((p) => p.userId), { kind: "cancelled", why: "few_players" });
    broadcast(t.id);
    return;
  }
  const patch: Partial<TRow> = { status: "live", startedAt: new Date() };
  if (t.format === "swiss") Object.assign(patch, { rounds: Math.max(1, Math.min(t.rounds || 5, active.length - 1)), currentRound: 0 });
  if (t.format === "knockout") {
    const size = nextPow2(active.length);
    Object.assign(patch, { rounds: Math.log2(size), currentRound: 1 });
    // Seeds by rating (1 = best); the standard bracket order keeps the top seeds apart.
    const ordered = [...active].sort((a, b) => b.rating - a.rating || a.joinedAt.getTime() - b.joinedAt.getTime());
    for (const [i, p] of ordered.entries()) await db.update(P).set({ seed: i + 1 }).where(and(eq(P.tournamentId, t.id), eq(P.userId, p.userId)));
  }
  const [row] = await db.update(T).set(patch).where(and(eq(T.id, t.id), eq(T.status, "upcoming"))).returning();
  if (!row) return;
  if (row.format === "arena") await notifyAll(row, active.map((p) => p.userId), { kind: "started" });
  broadcast(row.id);
  await processOne(row.id);
}

const loadState = async (tid: string) => {
  const players = await db.select().from(P).where(eq(P.tournamentId, tid));
  const games = await db.select().from(G).where(eq(G.tournamentId, tid)).orderBy(asc(G.createdAt));
  return { players, games };
};

// ---- arena

async function runArena(t: TRow) {
  const { players, games } = await loadState(t.id);
  const open = games.filter((g) => g.status !== "done");
  if (Date.now() >= endsAtOf(t)) {
    // Time is up: no new games; unstarted ones are dropped; the tournament ends when the last game finishes.
    const pend = open.filter((g) => g.status === "pending");
    if (pend.length) await db.update(G).set({ status: "done", result: "void", endedAt: new Date() }).where(inArray(G.id, pend.map((g) => g.id)));
    if (!open.some((g) => g.status === "playing")) await finish(t);
    return;
  }
  await launchPending(t, players, open.filter((g) => g.status === "pending"));
  const inGame = new Set(open.flatMap((g) => [g.aId, g.bId ?? ""]));
  const free = players.filter((p) => !p.withdrawn && !inGame.has(p.userId) && isWatching(t.id, p.userId) && isOnline(p.userId) && !isBusy(p.userId));
  const pairs = arenaPairings(free.map(toLite));
  if (!pairs.length) return;
  const created = await db
    .insert(G)
    .values(pairs.map(([a, b]) => ({ tournamentId: t.id, round: 0, slot: 0, aId: a, bId: b })))
    .returning();
  await launchPending(t, players, created);
}

// ---- swiss

async function runSwiss(t: TRow) {
  const { players, games } = await loadState(t.id);
  const current = games.filter((g) => g.round === t.currentRound);
  if (t.currentRound > 0 && current.some((g) => g.status !== "done")) {
    return launchPending(t, players, current.filter((g) => g.status === "pending"));
  }
  const active = players.filter((p) => !p.withdrawn);
  if (t.currentRound >= t.rounds || active.length < 2) return finish(t);
  const round = t.currentRound + 1;
  const { pairs, bye } = swissPairings(players.map(toLite), games as GameLite[]);
  await db.transaction(async (tx) => {
    await tx.update(T).set({ currentRound: round }).where(eq(T.id, t.id));
    if (pairs.length) await tx.insert(G).values(pairs.map(([a, b], slot) => ({ tournamentId: t.id, round, slot, aId: a, bId: b })));
    if (bye) {
      await tx.insert(G).values({ tournamentId: t.id, round, slot: pairs.length, aId: bye, bId: null, status: "done", result: "bye", pointsA: 1, endedAt: new Date() });
      const p = players.find((x) => x.userId === bye)!;
      await tx.update(P).set({ points: p.points + 1, byes: p.byes + 1 }).where(and(eq(P.tournamentId, t.id), eq(P.userId, bye)));
    }
  });
  const refs = await userRefs(players.map((p) => p.userId));
  for (const [a, b] of pairs) {
    await notifyTournament(a, t, { kind: "paired", round, opponent: refs.get(b) ?? null }).catch(() => {});
    await notifyTournament(b, t, { kind: "paired", round, opponent: refs.get(a) ?? null }).catch(() => {});
  }
  if (bye) await notifyTournament(bye, t, { kind: "paired", round, opponent: null }).catch(() => {});
  broadcast(t.id);
  const fresh = await db.select().from(G).where(and(eq(G.tournamentId, t.id), eq(G.round, round), eq(G.status, "pending")));
  await launchPending({ ...t, currentRound: round }, players, fresh);
}

// ---- knockout

async function runKnockout(t: TRow) {
  for (let guard = 0; guard < 8; guard++) {
    const { players, games } = await loadState(t.id);
    const cur = await db.query.tournaments.findFirst({ where: eq(T.id, t.id) });
    if (!cur || cur.status !== "live") return;
    const state = knockoutState(cur.rounds, players.map(toLite), games as GameLite[]);
    const row = state[cur.currentRound - 1] ?? [];
    const due = row.filter((m) => m.needsGame);
    if (due.length) {
      await db.insert(G).values(due.map((m) => ({ tournamentId: t.id, round: m.round, slot: m.slot, aId: m.a!, bId: m.b! })));
      if (!row.some((m) => m.games.length)) {
        // First game of each match in this round → tell both players who they meet.
        const refs = await userRefs(players.map((p) => p.userId));
        for (const m of due) {
          await notifyTournament(m.a!, cur, { kind: "paired", round: m.round, opponent: refs.get(m.b!) ?? null }).catch(() => {});
          await notifyTournament(m.b!, cur, { kind: "paired", round: m.round, opponent: refs.get(m.a!) ?? null }).catch(() => {});
        }
      }
      broadcast(t.id);
    }
    const pend = await db.select().from(G).where(and(eq(G.tournamentId, t.id), eq(G.round, cur.currentRound), eq(G.status, "pending")));
    if (pend.length) await launchPending(cur, players, pend);
    if (!row.every((m) => m.status === "done")) return;
    // Round decided: losers are out; next round or the end.
    for (const m of row) {
      const loser = m.winner && m.a && m.b ? (m.winner === m.a ? m.b : m.a) : null;
      if (loser) await db.update(P).set({ eliminatedRound: m.round }).where(and(eq(P.tournamentId, t.id), eq(P.userId, loser)));
    }
    if (cur.currentRound >= cur.rounds) return finish(cur);
    await db.update(T).set({ currentRound: cur.currentRound + 1 }).where(eq(T.id, t.id));
    broadcast(t.id);
  }
}

// ---------------------------------------------------------------- games

const launching = new Set<string>();
const ready = (userId: string) => isOnline(userId) && !isBusy(userId);

/**
 * Starts pending games whose players are both online and free. Swiss / knockout: a withdrawn player forfeits at
 * once; a player who stays away (offline / in another duel) for TOURNEY_NOSHOW_MS forfeits; both away → double
 * forfeit (knockout: the better seed goes through).
 */
async function launchPending(t: TRow, players: PRow[], pending: GRow[]) {
  const byId = new Map(players.map((p) => [p.userId, p]));
  for (const g of pending) {
    if (launching.has(g.id) || !g.bId) continue;
    const a = byId.get(g.aId);
    const b = byId.get(g.bId);
    const aOut = !a || (a.withdrawn && t.format !== "arena");
    const bOut = !b || (b.withdrawn && t.format !== "arena");
    if (aOut || bOut) {
      await forfeitGame(t, g, aOut, bOut, byId);
      continue;
    }
    if (ready(g.aId) && ready(g.bId)) {
      await launchGame(t, g);
      continue;
    }
    if (t.format !== "arena" && Date.now() - g.createdAt.getTime() > config.TOURNEY_NOSHOW_MS) {
      await forfeitGame(t, g, !ready(g.aId), !ready(g.bId), byId);
    }
  }
}

async function forfeitGame(t: TRow, g: GRow, aOut: boolean, bOut: boolean, byId: Map<string, PRow>) {
  let result: "a" | "b" | "double_forfeit";
  if (aOut && bOut) {
    if (t.format === "knockout") {
      // Somebody has to go through: the better seed.
      result = (byId.get(g.aId)?.seed ?? 1e9) <= (byId.get(g.bId!)?.seed ?? 1e9) ? "a" : "b";
    } else result = "double_forfeit";
  } else result = aOut ? "b" : "a";
  await recordResult(t, g, result, null, true);
}

async function launchGame(t: TRow, g: GRow) {
  launching.add(g.id);
  try {
    const [claimed] = await db.update(G).set({ status: "playing", startedAt: new Date() }).where(and(eq(G.id, g.id), eq(G.status, "pending"))).returning();
    if (!claimed) return;
    mm?.leave(g.aId);
    mm?.leave(g.bId!);
    let duel: Duel;
    try {
      duel = await Duel.launch(io!, {
        mode: t.mode as DuelMode,
        subjectId: t.subjectId,
        rated: t.rated,
        source: "tournament",
        a: g.aId,
        b: g.bId!,
        tournament: { id: t.id, name: t.name, round: g.round, onEnd: (r) => onGameEnd(t.id, g.id, r) },
      });
    } catch (e) {
      console.error("tournament game launch", e);
      await db.update(G).set({ status: "pending", startedAt: null }).where(eq(G.id, g.id));
      return;
    }
    await db.update(G).set({ duelId: duel.id }).where(eq(G.id, g.id));
    const refs = await tUsers(t.id, [g.aId, g.bId!]);
    for (const [me, other] of [
      [g.aId, g.bId!],
      [g.bId!, g.aId],
    ]) {
      emitToUser(me, "tournament.paired", { tournamentId: t.id, name: t.name, duelId: duel.id, round: g.round, subjectId: t.subjectId, mode: t.mode as DuelMode, opponent: refs.get(other)! });
    }
    broadcast(t.id);
  } finally {
    launching.delete(g.id);
  }
}

function onGameEnd(tid: string, gameId: string, r: DuelEndInfo) {
  void withLock(tid, async () => {
    const t = await db.query.tournaments.findFirst({ where: eq(T.id, tid) });
    const g = await db.query.tournamentGames.findFirst({ where: eq(G.id, gameId) });
    if (!t || !g || g.status === "done") return;
    if (r.aborted) {
      // Nobody played it out: arena drops it; swiss / knockout replay it (no-show rules apply again).
      if (t.format === "arena") await db.update(G).set({ status: "done", result: "void", endedAt: new Date() }).where(eq(G.id, g.id));
      else await db.update(G).set({ status: "pending", duelId: null, startedAt: null, createdAt: new Date() }).where(eq(G.id, g.id));
      broadcast(tid);
      return;
    }
    const result = r.winnerId === g.aId ? "a" : r.winnerId === g.bId ? "b" : "draw";
    await recordResult(t, g, result, r.scores, false);
    await processOne(tid);
  }).catch((e) => console.error("tournament game end", e));
}

/** Stores a game result and updates both players' points / record / arena streak in one transaction. */
async function recordResult(t: TRow, g: GRow, result: "a" | "b" | "draw" | "double_forfeit", scores: [number, number] | null, forfeit: boolean) {
  await db.transaction(async (tx) => {
    const [cur] = await tx.select().from(G).where(eq(G.id, g.id)).for("update");
    if (!cur || cur.status === "done") return;
    const sides = [g.aId, g.bId!];
    const rows = await tx.select().from(P).where(and(eq(P.tournamentId, t.id), inArray(P.userId, sides))).for("update");
    const pts: [number, number] = [0, 0];
    const fire: [boolean, boolean] = [false, false];
    for (const [i, uid] of sides.entries()) {
      const p = rows.find((x) => x.userId === uid);
      if (!p) continue;
      const outcome = result === "draw" ? "draw" : result === (i === 0 ? "a" : "b") ? "win" : "loss";
      fire[i] = t.format === "arena" && p.streak >= 2;
      pts[i] = result === "double_forfeit" ? 0 : pointsFor(t.format, outcome, fire[i]);
      await tx
        .update(P)
        .set({
          points: p.points + pts[i],
          games: p.games + 1,
          wins: p.wins + (outcome === "win" ? 1 : 0),
          draws: p.draws + (outcome === "draw" ? 1 : 0),
          losses: p.losses + (outcome === "loss" ? 1 : 0),
          streak: outcome === "win" ? p.streak + 1 : 0,
          lastOpponentId: sides[1 - i],
        })
        .where(and(eq(P.tournamentId, t.id), eq(P.userId, uid)));
    }
    await tx
      .update(G)
      .set({ status: "done", result, forfeit, scoreA: scores?.[0] ?? null, scoreB: scores?.[1] ?? null, pointsA: pts[0], pointsB: pts[1], fireA: fire[0], fireB: fire[1], endedAt: new Date() })
      .where(eq(G.id, g.id));
  });
  broadcast(t.id);
}

// ---------------------------------------------------------------- finish

async function finish(t: TRow) {
  const [row] = await db.update(T).set({ status: "finished", endedAt: new Date() }).where(and(eq(T.id, t.id), eq(T.status, "live"))).returning();
  if (!row) return;
  const { players, games } = await loadState(t.id);
  const ordered = orderPlayers({ ...row, status: "live" }, players, games);
  const granted = new Map<string, number>();
  await db.transaction(async (tx) => {
    for (const [i, r] of ordered.entries()) {
      // Prize XP for the top places, only to players who actually played (through the league ledger).
      const prize = r.row.games > 0 ? (row.prizeXp[i] ?? 0) : 0;
      const xp = prize > 0 ? await awardXp(tx, r.userId, prize) : 0;
      granted.set(r.userId, xp);
      await tx.update(P).set({ rank: i + 1, prizeXp: xp }).where(and(eq(P.tournamentId, t.id), eq(P.userId, r.userId)));
      // "Turnir g‘olibi" profile badge for the winner (one per tournament won), only if they actually played.
      if (i === 0 && r.row.games > 0) await awardBadge(tx, r.userId, BADGE_CHAMPION, t.id);
    }
  });
  for (const [i, r] of ordered.entries()) {
    await notifyTournament(r.userId, row, { kind: "result", rank: i + 1, players: ordered.length, xp: granted.get(r.userId) ?? 0 }).catch(() => {});
  }
  broadcast(t.id);
}

// ---------------------------------------------------------------- helpers

async function userRefs(ids: string[]) {
  const rows = ids.length
    ? await db.select({ id: schema.users.id, username: schema.users.username }).from(schema.users).where(inArray(schema.users.id, ids))
    : [];
  return new Map(rows.map((r) => [r.id, r]));
}
async function tUsers(tid: string, ids: string[]): Promise<Map<string, TournamentUser>> {
  const ps = await db.select().from(P).where(and(eq(P.tournamentId, tid), inArray(P.userId, ids)));
  const us = await db
    .select({ id: schema.users.id, username: schema.users.username, name: schema.users.name, avatarColor: schema.users.avatarColor })
    .from(schema.users)
    .where(inArray(schema.users.id, ids));
  return new Map(us.map((u) => [u.id, { ...u, rating: ps.find((p) => p.userId === u.id)?.rating ?? 1200 }]));
}

// ---------------------------------------------------------------- auto schedule

const ARENA_SUBJECTS: readonly string[] = SUBJECTS;
const TASHKENT_MS = 5 * 3600_000;
/** Keeps a platform blitz arena at 20:00 Tashkent for today and tomorrow (subject rotates by day). */
export async function ensureScheduled(now = Date.now()) {
  if (config.TOURNEY_AUTO_SCHEDULE !== "1") return;
  const dayStart = Math.floor((now + TASHKENT_MS) / 86_400_000) * 86_400_000 - TASHKENT_MS;
  for (const d of [0, 1]) {
    const at = new Date(dayStart + d * 86_400_000 + 20 * 3600_000);
    if (at.getTime() < now + 60_000) continue;
    const exists = await db.query.tournaments.findFirst({ where: and(eq(T.startsAt, at), isNull(T.createdBy), isNull(T.communityId)) });
    if (exists) continue;
    const subjectId = ARENA_SUBJECTS[Math.floor(at.getTime() / 86_400_000) % ARENA_SUBJECTS.length];
    await db.insert(T).values({
      name: `Kechki Arena — ${subjectName(subjectId)}`,
      description: "Har kuni 20:00 da: 60 daqiqa Blitz, bo‘sh bo‘lishingiz bilan yangi raqib.",
      format: "arena",
      subjectId,
      mode: "blitz",
      startsAt: at,
      durationMin: 60,
      organizer: "Ilm-Mate",
    });
  }
}

// ---------------------------------------------------------------- startup

let ticking = false;
async function tick() {
  if (ticking) return;
  ticking = true;
  try {
    const soon = new Date(Date.now() + config.TOURNEY_REMIND_MIN * 60_000 + 5_000);
    const due = await db
      .select({ id: T.id })
      .from(T)
      .where(or(eq(T.status, "live"), and(eq(T.status, "upcoming"), lte(T.startsAt, soon))));
    await Promise.all(due.map((d) => withLock(d.id, () => processOne(d.id)).catch((e) => console.error("tournament", d.id, e))));
  } finally {
    ticking = false;
  }
}

/** Socket handlers (watch / unwatch), restart recovery, the job and the evening-arena schedule. */
export function startTournaments(server: IO, matchmaker: Matchmaker) {
  io = server;
  mm = matchmaker;
  server.on("connection", (socket) => {
    const user = socket.data.user as { id: string };
    socket.on("tournament.watch", async (p) => {
      if (typeof p?.tournamentId !== "string") return;
      const t = await db.query.tournaments.findFirst({ where: eq(T.id, p.tournamentId) }).catch(() => undefined);
      if (!t) return;
      // The duel page of a tournament game watches too: re-sync the running game instead of queueing.
      const live = activeDuels.get(user.id);
      if (live?.tournament?.id === t.id) {
        live.resync(user.id);
        return;
      }
      watch(socket, user.id, t.id);
      broadcast(t.id);
      if (t.status === "live" && t.format === "arena") kick(t.id);
    });
    socket.on("tournament.unwatch", (p) => typeof p?.tournamentId === "string" && unwatch(socket, user.id, p.tournamentId));
    socket.on("disconnect", () => {
      for (const tid of [...((socket.data.tournaments as Set<string> | undefined) ?? [])]) unwatch(socket, user.id, tid);
    });
  });
  void (async () => {
    // Games that were running when the server stopped lost their duel: arena drops them, swiss / knockout replay them.
    const stale = await db.select().from(G).where(eq(G.status, "playing"));
    for (const g of stale) {
      const t = await db.query.tournaments.findFirst({ where: eq(T.id, g.tournamentId) });
      if (t?.format === "arena") await db.update(G).set({ status: "done", result: "void", endedAt: new Date() }).where(eq(G.id, g.id));
      else await db.update(G).set({ status: "pending", duelId: null, startedAt: null, createdAt: new Date() }).where(eq(G.id, g.id));
    }
    await ensureScheduled().catch((e) => console.error("tournament schedule", e));
    setInterval(() => void tick().catch((e) => console.error("tournament tick", e)), config.TOURNEY_TICK_MS).unref();
    setInterval(() => void ensureScheduled().catch((e) => console.error("tournament schedule", e)), 3600_000).unref();
  })().catch((e) => console.error("tournaments start", e));
}
