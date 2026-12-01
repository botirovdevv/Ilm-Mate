// Pure tournament logic: scoring, standings order, swiss / arena pairing, knockout bracket state. No DB access.
import type { TournamentFormat, TournamentGameResult } from "../contract/events.js";

export interface PlayerLite {
  userId: string;
  rating: number;
  points: number;
  wins: number;
  byes: number;
  seed: number | null;
  eliminatedRound: number | null;
  withdrawn: boolean;
  lastOpponentId: string | null;
}
export interface GameLite {
  round: number;
  slot: number;
  aId: string;
  bId: string | null;
  status: "pending" | "playing" | "done";
  result: TournamentGameResult | null;
  forfeit: boolean;
  scoreA: number | null;
  scoreB: number | null;
  pointsA: number;
  pointsB: number;
}

// ---------------------------------------------------------------- scoring

/**
 * Tournament points for one finished game from a side's view. Arena: win 2 / draw 1, doubled on fire
 * (2+ wins in a row before this game). Swiss: win 1 / draw ½ / bye 1. Knockout: game wins (draw 0).
 */
export function pointsFor(format: TournamentFormat, outcome: "win" | "draw" | "loss", fire: boolean) {
  if (outcome === "loss") return 0;
  if (format === "arena") return (outcome === "win" ? 2 : 1) * (fire ? 2 : 1);
  if (format === "swiss") return outcome === "win" ? 1 : 0.5;
  return outcome === "win" ? 1 : 0;
}

/** Swiss Buchholz: sum of the opponents' points (byes and double forfeits don't count). */
export function buchholz(userId: string, games: GameLite[], pointsOf: Map<string, number>) {
  let s = 0;
  for (const g of games) {
    if (g.status !== "done" || !g.bId || g.result === "void") continue;
    if (g.aId === userId) s += pointsOf.get(g.bId) ?? 0;
    else if (g.bId === userId) s += pointsOf.get(g.aId) ?? 0;
  }
  return s;
}

/** Final / live order. Knockout: still in (champion) first, then by the round they lost in (later = better), then seed. */
export function sortStandings<T extends PlayerLite & { tiebreak: number }>(format: TournamentFormat, rows: T[]): T[] {
  const byRating = (a: T, b: T) => b.rating - a.rating || a.userId.localeCompare(b.userId);
  if (format === "knockout") {
    const out = (p: T) => p.eliminatedRound ?? 1e9;
    return [...rows].sort((a, b) => out(b) - out(a) || (a.seed ?? 1e9) - (b.seed ?? 1e9) || byRating(a, b));
  }
  return [...rows].sort((a, b) => b.points - a.points || b.tiebreak - a.tiebreak || b.wins - a.wins || byRating(a, b));
}

// ---------------------------------------------------------------- swiss

/**
 * Next swiss round: players ordered by points then rating; odd count → the lowest player without a bye yet sits
 * out (bye). Each player takes the nearest unpaired one they haven't met; if all are met, the nearest one.
 */
export function swissPairings(players: PlayerLite[], games: GameLite[]): { pairs: [string, string][]; bye: string | null } {
  const met = new Set<string>();
  for (const g of games) if (g.bId) met.add(`${g.aId}|${g.bId}`).add(`${g.bId}|${g.aId}`);
  const order = players.filter((p) => !p.withdrawn).sort((a, b) => b.points - a.points || b.rating - a.rating || a.userId.localeCompare(b.userId));
  const ids = order.map((p) => p.userId);
  // Bye candidates: from the bottom, players without a bye first.
  const fromBottom = [...order].reverse();
  const fresh = fromBottom.filter((p) => p.byes === 0);
  const byeCandidates: (string | null)[] = ids.length % 2 === 0 ? [null] : (fresh.length ? fresh : fromBottom).map((p) => p.userId);
  for (const bye of byeCandidates) {
    const pairs = matchNoRematch(ids.filter((id) => id !== bye), met);
    if (pairs) return { pairs, bye };
  }
  // No rematch-free pairing exists: nearest neighbours, avoiding rematches where possible.
  const bye = byeCandidates[0];
  const left = ids.filter((id) => id !== bye);
  const pairs: [string, string][] = [];
  while (left.length > 1) {
    const a = left.shift()!;
    let j = left.findIndex((b) => !met.has(`${a}|${b}`));
    if (j < 0) j = 0;
    pairs.push([a, left.splice(j, 1)[0]]);
  }
  return { pairs, bye };
}

/** Top-down pairing with backtracking so nobody meets the same opponent twice (bounded search; null = none found). */
function matchNoRematch(ids: string[], met: Set<string>): [string, string][] | null {
  let budget = 50_000;
  const go = (left: string[]): [string, string][] | null => {
    if (!left.length) return [];
    if (--budget < 0) return null;
    const [a, ...rest] = left;
    for (let j = 0; j < rest.length; j++) {
      const b = rest[j];
      if (met.has(`${a}|${b}`)) continue;
      const sub = go([...rest.slice(0, j), ...rest.slice(j + 1)]);
      if (sub) return [[a, b], ...sub];
    }
    return null;
  };
  return go(ids);
}

// ---------------------------------------------------------------- arena

/** Free arena players (ordered by points) are paired with a neighbour, avoiding an immediate rematch when possible. */
export function arenaPairings(free: PlayerLite[]): [string, string][] {
  const left = [...free].sort((a, b) => b.points - a.points || b.rating - a.rating);
  const pairs: [string, string][] = [];
  while (left.length > 1) {
    const a = left.shift()!;
    let j = left.findIndex((b) => b.userId !== a.lastOpponentId && a.userId !== b.lastOpponentId);
    if (j < 0) j = 0;
    pairs.push([a.userId, left.splice(j, 1)[0].userId]);
  }
  return pairs;
}

// ---------------------------------------------------------------- knockout

export const nextPow2 = (n: number) => {
  let s = 2;
  while (s < n) s *= 2;
  return s;
};

/** Standard seeding order for a bracket of `size`: 1 v size, … so the top seeds meet last. [1,4,2,3] for 4. */
export function bracketOrder(size: number): number[] {
  let order = [1, 2];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((s) => [s, n + 1 - s]);
  }
  return order;
}

export interface MatchState {
  round: number;
  slot: number;
  a: string | null;
  b: string | null;
  winsA: number;
  winsB: number;
  winner: string | null;
  /** waiting = an earlier match isn't decided; pending = a game is due or not started; playing; done. */
  status: "waiting" | "pending" | "playing" | "done";
  /** Both players known, undecided, and no game pending / playing → the engine creates one. */
  needsGame: boolean;
  games: GameLite[];
}

/** Final: first to 2 wins (max 5 games); earlier rounds: 1 win (max 3 games, draws replayed). Then the better seed. */
export const winsNeeded = (round: number, rounds: number) => (round === rounds ? 2 : 1);
const maxGames = (round: number, rounds: number) => (round === rounds ? 5 : 3);

export function knockoutState(rounds: number, players: PlayerLite[], games: GameLite[]): MatchState[][] {
  if (rounds < 1) return [];
  const size = 2 ** rounds;
  const bySeed = new Map(players.filter((p) => p.seed !== null).map((p) => [p.seed!, p.userId]));
  const seedOf = new Map(players.map((p) => [p.userId, p.seed ?? 1e9]));
  const order = bracketOrder(size);
  const out: MatchState[][] = [];
  for (let r = 1; r <= rounds; r++) {
    const count = size >> r;
    const row: MatchState[] = [];
    for (let s = 0; s < count; s++) {
      let a: string | null;
      let b: string | null;
      let known: boolean;
      if (r === 1) {
        a = bySeed.get(order[2 * s]) ?? null;
        b = bySeed.get(order[2 * s + 1]) ?? null;
        known = true;
      } else {
        const pa = out[r - 2][2 * s];
        const pb = out[r - 2][2 * s + 1];
        a = pa.winner;
        b = pb.winner;
        known = pa.status === "done" && pb.status === "done";
      }
      const gs = games.filter((g) => g.round === r && g.slot === s);
      const m: MatchState = { round: r, slot: s, a, b, winsA: 0, winsB: 0, winner: null, status: "waiting", needsGame: false, games: gs };
      if (!known) {
        row.push(m);
        continue;
      }
      if (!a || !b) {
        // Bye (or an empty slot pair): the present player goes through.
        m.winner = a ?? b;
        m.status = "done";
        row.push(m);
        continue;
      }
      const done = gs.filter((g) => g.status === "done" && g.result !== "void");
      for (const g of done) {
        const aIsA = g.aId === a;
        if (g.result === "a") aIsA ? m.winsA++ : m.winsB++;
        else if (g.result === "b") aIsA ? m.winsB++ : m.winsA++;
      }
      const forfeit = done.find((g) => g.forfeit && (g.result === "a" || g.result === "b"));
      const need = winsNeeded(r, rounds);
      if (forfeit) m.winner = forfeit.result === "a" ? forfeit.aId : forfeit.bId;
      else if (m.winsA >= need) m.winner = a;
      else if (m.winsB >= need) m.winner = b;
      else if (done.length >= maxGames(r, rounds)) m.winner = (seedOf.get(a) ?? 1e9) <= (seedOf.get(b) ?? 1e9) ? a : b;
      if (m.winner) m.status = "done";
      else if (gs.some((g) => g.status === "playing")) m.status = "playing";
      else {
        m.status = "pending";
        m.needsGame = !gs.some((g) => g.status === "pending");
      }
      row.push(m);
    }
    out.push(row);
  }
  return out;
}
