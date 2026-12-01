// End-to-end smoke test for tournaments. Start the server with a fast job + short no-show window, and pass the
// same env here:
//   TOURNEY_TICK_MS=500 TOURNEY_NOSHOW_MS=3000 pnpm dev      then      pnpm smoke:tournaments
// Fresh users per run (`tn<run>_…`); scripted players answer from the DB key so every result is deterministic:
// a player with skill k answers the first k questions of a bullet duel correctly, the rest wrong.
// 1. REST: create (validation, community admins only), list / mine, join / withdraw, rating limits, full, members only,
//    cancel (+ notification).
// 2. Arena: "starting soon" + "started" notifications, pairing of watching players over real live duels
//    (`source: "tournament"`, `match.found.tournament`), win 2 / draw 1 / fire after 2 wins = double, pause,
//    live `tournament.updated`, end at time, ranks + prize XP (awardXp) + result notifications.
// 3. Swiss (5 players, 3 rounds): byes (1 point, never twice), no rematches, a no-show forfeits, Buchholz, final order.
// 4. Knockout (5 players → bracket of 8): seeds, byes, best-of-3 final, eliminations, champion, ranks.
import { io, type Socket } from "socket.io-client";
import { eq, inArray } from "drizzle-orm";
import { db, pool, schema } from "../src/db/index.js";

const BASE = process.env.BASE_URL ?? "http://localhost:4000";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const RUN = Date.now().toString(36).slice(-5);

function check(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`  ok  ${msg}`);
}

async function login(username: string) {
  const r = await fetch(`${BASE}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username }) });
  if (!r.ok) throw new Error(`login ${username}: ${r.status}`);
  return (await r.json()) as { token: string; user: { id: string; username: string } };
}

const rest = (token?: string) => {
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(`${BASE}/api${path}`, {
      method,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: r.status, body: (await r.json().catch(() => ({}))) as any };
  };
  return { get: (p: string) => call("GET", p), post: (p: string, b: unknown = {}) => call("POST", p, b), del: (p: string) => call("DELETE", p) };
};

const keyCache = new Map<string, string[]>();
async function correctOf(questionId: string) {
  if (!keyCache.has(questionId)) {
    const q = await db.query.questions.findFirst({ where: eq(schema.questions.id, questionId) });
    keyCache.set(questionId, q?.correctAnswer ?? []);
  }
  return keyCache.get(questionId)!;
}

/** A scripted player: one socket, auto-plays every duel it is put into, records tournament events + notifications. */
async function player(name: string, skill: number) {
  const auth = await login(`tn${RUN}_${name}`);
  const s: Socket = io(BASE, { auth: { token: auth.token }, transports: ["websocket"] });
  await new Promise<void>((res, rej) => {
    s.on("connect", () => res());
    s.on("connect_error", rej);
  });
  const p = {
    name,
    id: auth.user.id,
    username: auth.user.username,
    token: auth.token,
    api: rest(auth.token),
    s,
    paired: [] as any[],
    matches: [] as any[],
    ends: [] as any[],
    notes: [] as any[],
    updates: [] as any[],
  };
  s.on("match.found", (m: any) => p.matches.push(m));
  s.on("question.show", async (q: any) => {
    const key = await correctOf(q.question.id);
    const wrong = q.question.options.find((o: any) => !key.includes(o.id))?.id ?? q.question.options[0].id;
    await sleep(120);
    s.emit("answer.submit", { questionId: q.question.id, answer: q.index < skill ? key : [wrong], confident: false });
  });
  s.on("duel.end", (e: any) => p.ends.push(e));
  s.on("tournament.paired", (e: any) => p.paired.push(e));
  s.on("tournament.updated", (d: any) => p.updates.push(d));
  s.on("notification.new", (n: any) => n.kind === "tournament" && p.notes.push(n));
  return p;
}
type Player = Awaited<ReturnType<typeof player>>;

async function waitFor<T>(what: string, fn: () => Promise<T | null | undefined | false>, ms = 60_000, every = 400): Promise<T> {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    const v = await fn();
    if (v) return v as T;
    await sleep(every);
  }
  throw new Error(`timeout: ${what}`);
}

const inMin = (m: number) => Date.now() + m * 60_000;
const setStart = (id: string, at: Date) => db.update(schema.tournaments).set({ startsAt: at }).where(eq(schema.tournaments.id, id));

// ---------------------------------------------------------------- 1. REST
async function restChecks(a: Player, b: Player, c: Player) {
  console.log("\n# REST: create / join / limits / cancel");
  const anon = rest();
  const bad = await a.api.post("/tournaments", { name: "X", format: "arena", subjectId: "math", mode: "bullet", startsAt: inMin(10) });
  check(bad.status === 400, "name too short → 400");
  const soon = await a.api.post("/tournaments", { name: "Too soon", format: "arena", subjectId: "math", mode: "bullet", startsAt: Date.now() + 5_000 });
  check(soon.status === 400 && soon.body.error === "starts_too_soon", "start < 1 min ahead → starts_too_soon");
  check((await anon.post("/tournaments", {})).status === 401, "create needs login");

  const t = await a.api.post("/tournaments", { name: `Smoke Swiss ${RUN}`, format: "swiss", subjectId: "physics", mode: "blitz", startsAt: inMin(30), rounds: 4, minRating: 1100, maxRating: 1300, prize: "Nishon" });
  check(t.status === 201 && t.body.format === "swiss" && t.body.rounds === 4 && t.body.organizer && t.body.canManage === true && t.body.registered === false, "create swiss → 201, creator canManage");
  check(t.body.durationMin > 0 && t.body.endsAt > t.body.startsAt, "swiss gets an estimated duration");
  const id = t.body.id;
  const j = await b.api.post(`/tournaments/${id}/join`);
  check(j.status === 200 && j.body.registered === true && j.body.playerCount === 1, "join → registered, 1 player");
  check((await b.api.post(`/tournaments/${id}/join`)).body.playerCount === 1, "join again is idempotent");
  const list = await anon.get("/tournaments?status=upcoming");
  check(list.status === 200 && list.body.some((x: any) => x.id === id && x.registered === false), "public list has it (anonymous)");
  const mine = await b.api.get("/tournaments?mine=1");
  check(mine.body.some((x: any) => x.id === id && x.registered), "?mine=1 lists my registration");
  const d = await anon.get(`/tournaments/${id}`);
  check(d.status === 200 && d.body.standings.length === 1 && d.body.standings[0].user.id === b.id && d.body.bracket.length === 0, "detail: standings with the player");
  check((await anon.get("/tournaments/00000000-0000-0000-0000-000000000000")).status === 404, "unknown id → 404");
  const w = await b.api.post(`/tournaments/${id}/withdraw`);
  check(w.status === 200 && w.body.registered === false && w.body.playerCount === 0, "withdraw before start → off the list");

  // Rating limits (fresh users are 1200).
  const low = await a.api.post("/tournaments", { name: `Smoke Strong ${RUN}`, format: "arena", subjectId: "math", mode: "blitz", startsAt: inMin(30), minRating: 1300 });
  const lowJ = await b.api.post(`/tournaments/${low.body.id}/join`);
  check(lowJ.status === 403 && lowJ.body.error === "rating_low" && lowJ.body.minRating === 1300 && lowJ.body.myRating === 1200, "min rating → 403 rating_low");
  check((await b.api.get(`/tournaments/${low.body.id}`)).body.joinBlock === "rating_low", "joinBlock rating_low in the detail");
  const high = await a.api.post("/tournaments", { name: `Smoke Novice ${RUN}`, format: "arena", subjectId: "math", mode: "blitz", startsAt: inMin(30), maxRating: 1100 });
  check((await b.api.post(`/tournaments/${high.body.id}/join`)).body.error === "rating_high", "max rating → rating_high");
  const range = await a.api.post("/tournaments", { name: `Smoke Bad range ${RUN}`, format: "arena", subjectId: "math", mode: "blitz", startsAt: inMin(30), minRating: 1500, maxRating: 1400 });
  check(range.status === 400 && range.body.error === "bad_rating_range", "min ≥ max → bad_rating_range");

  // Full.
  const ko = await a.api.post("/tournaments", { name: `Smoke Duo ${RUN}`, format: "knockout", subjectId: "math", mode: "bullet", startsAt: inMin(30), maxPlayers: 2 });
  await a.api.post(`/tournaments/${ko.body.id}/join`);
  await b.api.post(`/tournaments/${ko.body.id}/join`);
  const full = await c.api.post(`/tournaments/${ko.body.id}/join`);
  check(full.status === 409 && full.body.error === "full", "max players → 409 full");
  check((await c.api.get(`/tournaments/${ko.body.id}`)).body.joinBlock === "full", "joinBlock full");

  // Community tournaments.
  const comm = await a.api.post("/communities", { name: `Turnir klubi ${RUN}`, subjectId: "math" });
  check(comm.status === 201, "community created (a = owner)");
  const notAdmin = await b.api.post("/tournaments", { name: `Club cup ${RUN}`, format: "arena", subjectId: "math", mode: "blitz", startsAt: inMin(30), communitySlug: comm.body.slug });
  check(notAdmin.status === 403 && notAdmin.body.error === "not_admin", "community tournament by a non-admin → 403");
  const ct = await a.api.post("/tournaments", { name: `Club cup ${RUN}`, format: "arena", subjectId: "math", mode: "blitz", startsAt: inMin(30), communitySlug: comm.body.slug });
  check(ct.status === 201 && ct.body.community?.slug === comm.body.slug && ct.body.organizer === comm.body.name, "community tournament by the owner (organizer = community)");
  const mo = await b.api.post(`/tournaments/${ct.body.id}/join`);
  check(mo.status === 403 && mo.body.error === "members_only", "non-member → members_only");
  await b.api.post(`/communities/${comm.body.slug}/join`);
  check((await b.api.post(`/tournaments/${ct.body.id}/join`)).body.registered === true, "after joining the community → registered");
  const byComm = await anon.get(`/tournaments?community=${comm.body.slug}`);
  check(byComm.body.length === 1 && byComm.body[0].id === ct.body.id, "?community= lists the community's tournaments");

  // Cancel.
  check((await b.api.del(`/tournaments/${ct.body.id}`)).status === 403, "a player can't cancel");
  const before = b.notes.length;
  const del = await a.api.del(`/tournaments/${ct.body.id}`);
  check(del.status === 200, "owner cancels");
  check((await anon.get(`/tournaments/${ct.body.id}`)).body.status === "cancelled", "status cancelled");
  await waitFor("cancel notification", async () => b.notes.length > before && b.notes.at(-1).text.includes("bekor"), 5000);
  check(b.notes.at(-1).href === `/t/${ct.body.id}`, "registered player notified (→ /t/:id)");
  check((await b.api.post(`/tournaments/${ct.body.id}/join`)).body.error === "closed", "join a cancelled one → closed");
  // Tidy: cancel the others so they never start.
  for (const x of [id, low.body.id, high.body.id, ko.body.id]) await a.api.del(`/tournaments/${x}`);
}

// ---------------------------------------------------------------- 2. Arena
async function arena(players: Player[]) {
  console.log("\n# Arena");
  const [p1, p2, p3, p4] = players;
  const t = await p1.api.post("/tournaments", { name: `Smoke Arena ${RUN}`, format: "arena", subjectId: "math", mode: "bullet", startsAt: inMin(20), durationMin: 10 });
  check(t.status === 201 && t.body.durationMin === 10, "arena created (10 min)");
  const id = t.body.id;
  for (const p of players) check((await p.api.post(`/tournaments/${id}/join`)).body.registered, `${p.name} joined`);
  // Starting soon: move the start inside the reminder window.
  await setStart(id, new Date(Date.now() + 2 * 60_000));
  await waitFor("soon notification", async () => players.every((p) => p.notes.some((n) => n.text.includes("daqiqadan keyin"))), 10_000);
  check(true, "everyone got 'starting soon'");
  for (const p of players) p.s.emit("tournament.watch", { tournamentId: id });
  // Start now with ~50 s of play left (end = start + 10 min).
  await setStart(id, new Date(Date.now() - 10 * 60_000 + 50_000));
  await waitFor("live", async () => (await p1.api.get(`/tournaments/${id}`)).body.status === "live", 10_000);
  check(true, "arena went live");
  await waitFor("started notification", async () => players.every((p) => p.notes.some((n) => n.text.includes("boshlandi"))), 10_000);
  check(true, "'started' notification to every player");
  await waitFor("first pairing", async () => players.filter((p) => p.paired.length > 0).length >= 4, 15_000);
  const m = p1.matches.at(-1);
  check(m?.tournament?.id === id && m.tournament.name.includes("Arena"), "match.found carries the tournament");
  check(p1.paired[0].tournamentId === id && p1.paired[0].opponent.username, "tournament.paired with the opponent");
  // p4 pauses after its first game.
  await waitFor("p4 first game", async () => p4.ends.length >= 1, 30_000);
  const paused = await p4.api.post(`/tournaments/${id}/withdraw`);
  check(paused.status === 200 && paused.body.registered === false, "p4 pauses (arena withdraw = pause)");
  const p4Games = p4.ends.length;
  const done = await waitFor("arena finished", async () => {
    const d = (await p1.api.get(`/tournaments/${id}`)).body;
    return d.status === "finished" ? d : null;
  }, 90_000, 1000);
  check(p4.ends.length <= p4Games + 1, "paused player not paired again (at most the game already running)");
  const duels = await db.select().from(schema.duels).where(inArray(schema.duels.id, done.games.map((g: any) => g.duelId).filter(Boolean)));
  check(duels.length > 0 && duels.every((d) => d.source === "tournament" && d.rated), "games are rated live duels with source tournament");
  const top = done.standings[0];
  check(top.user.id === p1.id && top.rank === 1, `p1 (always right) wins the arena with ${top.points} points in ${top.games} games`);
  const p1Games = done.games.filter((g: any) => g.status === "done" && g.result !== "void" && (g.a.id === p1.id || g.b?.id === p1.id));
  const p1Pts = p1Games.map((g: any) => (g.a.id === p1.id ? g.pointsA : g.pointsB));
  check(p1Games.every((g: any) => (g.a.id === p1.id ? g.result === "a" : g.result === "b")), "p1 won every game");
  check(p1Pts.slice(0, 2).every((x: number) => x === 2), "first two wins = 2 points each");
  if (p1Pts.length >= 3) check(p1Pts.slice(2).every((x: number) => x === 4) && p1Games.slice(2).every((g: any) => (g.a.id === p1.id ? g.fireA : g.fireB)), "3rd+ win in a row = fire, 4 points");
  check(top.points === p1Pts.reduce((s: number, x: number) => s + x, 0), "standings points = sum of game points");
  const draws = done.games.filter((g: any) => g.result === "draw");
  check(draws.every((g: any) => g.pointsA === g.pointsB && g.pointsA >= 1), "draws (both wrong) give 1 (2 on fire) each");
  check(done.standings.every((s: any, i: number) => s.rank === i + 1), "ranks 1..n");
  check(top.prizeXp > 0 && done.standings[1].prizeXp > 0, `prize XP granted (1st ${top.prizeXp}, 2nd ${done.standings[1].prizeXp})`);
  const champBadge = async (u: string) => ((await rest().get(`/users/${u}`)).body.badges ?? []).find((b: any) => b.code === "champion");
  check((await champBadge(p1.username))?.count === 1 && !(await champBadge(done.standings[1].user.username)), "“Turnir g‘olibi” badge on the winner’s profile only");
  await waitFor("result notification", async () => p1.notes.some((n) => n.text.includes("tugadi") && n.text.includes("1-o‘rin")), 5000);
  check(true, "result notification: 1-o‘rin");
  check(p1.updates.some((u) => u.id === id && u.status === "live" && u.standings.length === 4), "live tournament.updated pushed while playing");
  check(p1.updates.at(-1).registered === true && p4.updates.at(-1).registered === false, "pushed state has each viewer's own `registered`");
  const rematch = await new Promise<string>((res) => {
    p1.s.once("rematch.declined", (r: any) => res(r.reason));
    p1.s.emit("rematch.request", { duelId: p1.ends.at(-1).duelId });
    setTimeout(() => res("none"), 3000);
  });
  check(rematch === "unavailable", "no rematch for tournament games");
  return id;
}

// ---------------------------------------------------------------- 3. Swiss
async function swiss(players: Player[], noShow: Player) {
  console.log("\n# Swiss");
  const all = [...players, noShow];
  const t = await players[0].api.post("/tournaments", { name: `Smoke Swiss run ${RUN}`, format: "swiss", subjectId: "history", mode: "bullet", startsAt: inMin(20), rounds: 3, rated: false });
  const id = t.body.id;
  for (const p of all) await p.api.post(`/tournaments/${id}/join`);
  noShow.s.disconnect(); // registered but never shows up
  await setStart(id, new Date(Date.now() - 1000));
  const done = await waitFor("swiss finished", async () => {
    const d = (await players[0].api.get(`/tournaments/${id}`)).body;
    return d.status === "finished" ? d : null;
  }, 150_000, 1000);
  check(done.rounds === 3 && done.currentRound === 3, "3 rounds played");
  for (let r = 1; r <= 3; r++) {
    const g = done.games.filter((x: any) => x.round === r);
    check(g.length === 3 && g.filter((x: any) => x.result === "bye").length === 1, `round ${r}: 2 games + 1 bye`);
  }
  const byes = done.games.filter((g: any) => g.result === "bye").map((g: any) => g.a.id);
  check(new Set(byes).size === 3, "never two byes for one player");
  const pairs = done.games.filter((g: any) => g.b).map((g: any) => [g.a.id, g.b.id].sort().join("|"));
  check(new Set(pairs).size === pairs.length, "no rematches");
  const ns = done.games.filter((g: any) => g.b && (g.a.id === noShow.id || g.b.id === noShow.id));
  check(ns.length > 0 && ns.every((g: any) => g.forfeit && (g.a.id === noShow.id ? g.result === "b" : g.result === "a")), "no-show forfeits every game");
  const total = done.standings.reduce((s: number, x: any) => s + x.points, 0);
  check(total === 9, "points: 1 per game + 1 per bye = 9");
  check(done.standings[0].user.id === players[0].id && done.standings[0].points === 3, "strongest player: 3/3, first");
  const nsRow = done.standings.find((s: any) => s.user.id === noShow.id);
  check(nsRow.rank === 5 || nsRow.points <= 1, "no-show at the bottom (only a bye point at most)");
  check(done.standings.every((s: any, i: number) => i === 0 || done.standings[i - 1].points >= s.points), "standings sorted by points");
  check(done.standings.some((s: any) => s.tiebreak > 0), "Buchholz tiebreak filled");
  const paired = players[1].notes.filter((n) => n.href === `/t/${id}` && n.text.includes("-tur"));
  check(paired.length === 3, "a 'round paired' notification per round");
  const duels = await db.select().from(schema.duels).where(inArray(schema.duels.id, done.games.map((g: any) => g.duelId).filter(Boolean)));
  check(duels.length === 6 - ns.length && duels.every((d) => !d.rated), "unrated tournament → unrated duels (forfeits have none)");
}

// ---------------------------------------------------------------- 4. Knockout
async function knockout(players: Player[]) {
  console.log("\n# Knockout");
  const t = await players[0].api.post("/tournaments", { name: `Smoke Cup ${RUN}`, format: "knockout", subjectId: "uzlang", mode: "bullet", startsAt: inMin(20), rated: false });
  const id = t.body.id;
  for (const p of players) await p.api.post(`/tournaments/${id}/join`); // equal ratings → seeds in join order
  await setStart(id, new Date(Date.now() - 1000));
  const live = await waitFor("knockout live", async () => {
    const d = (await players[0].api.get(`/tournaments/${id}`)).body;
    return d.status === "live" ? d : null;
  }, 10_000);
  check(live.rounds === 3 && live.bracket.length === 3 && live.bracket[0].length === 4, "5 players → bracket of 8, 3 rounds");
  check(live.bracket[0].filter((m: any) => !m.a || !m.b).length === 3, "3 byes in round 1");
  const done = await waitFor("knockout finished", async () => {
    const d = (await players[0].api.get(`/tournaments/${id}`)).body;
    return d.status === "finished" ? d : null;
  }, 180_000, 1000);
  const [k1, k2, k3, k4, k5] = players;
  const final = done.bracket[2][0];
  check(final.winnerId === k1.id && [final.a?.id, final.b?.id].includes(k2.id), "final: seed 1 beats seed 2");
  check(final.winsA + final.winsB === 2 && Math.max(final.winsA, final.winsB) === 2, "final is best of 3 (2–0)");
  check(done.games.filter((g: any) => g.round === 3).length === 2, "two final games");
  check(done.bracket[0].find((m: any) => m.a && m.b).winnerId === k4.id, "round 1: seed 4 beats seed 5");
  const order = done.standings.map((s: any) => s.user.id);
  check(JSON.stringify(order) === JSON.stringify([k1.id, k2.id, k3.id, k4.id, k5.id]), "ranks: champion, finalist, semis by seed, round 1 loser");
  check(done.standings[1].eliminatedRound === 3 && done.standings[0].eliminatedRound === null && done.standings[4].eliminatedRound === 1, "eliminated rounds stored");
  check(done.standings[0].prizeXp > 0, `champion prize XP ${done.standings[0].prizeXp}`);
  const badges = (await rest(k1.token).get("/me")).body.badges ?? [];
  check(badges.some((b: any) => b.code === "champion" && b.count === 1), "knockout champion gets the “Turnir g‘olibi” badge (/me)");
}

async function main() {
  console.log(`run ${RUN} against ${BASE}`);
  const [a, b, c] = await Promise.all([player("ra", 5), player("rb", 0), player("rc", 0)]);
  await restChecks(a, b, c);
  for (const p of [a, b, c]) p.s.disconnect();

  const arenaPlayers = await Promise.all([player("a1", 5), player("a2", 0), player("a3", 0), player("a4", 0)]);
  const swissPlayers = await Promise.all([player("s1", 5), player("s2", 4), player("s3", 3), player("s4", 2)]);
  const swissNoShow = await player("s5", 1);
  // Join order fixes the knockout seeds; skill decreases with the seed.
  const koPlayers: Player[] = [];
  for (const [n, k] of [["k1", 5], ["k2", 4], ["k3", 3], ["k4", 2], ["k5", 1]] as const) koPlayers.push(await player(n, k));

  await Promise.all([arena(arenaPlayers), swiss(swissPlayers, swissNoShow), knockout(koPlayers)]);
  for (const p of [...arenaPlayers, ...swissPlayers, ...koPlayers]) p.s.disconnect();
  console.log("\nALL TOURNAMENT CHECKS PASSED");
  await pool.end();
  process.exit(0);
}

main().catch(async (e) => {
  console.error(e);
  await pool.end().catch(() => {});
  process.exit(1);
});
