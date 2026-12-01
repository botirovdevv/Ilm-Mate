// End-to-end smoke test for daily-duel notifications + weekly XP leagues. Run with the server up:  pnpm smoke:leagues
// 1. Week calendar: ISO weeks on the Asia/Tashkent clock (Sunday 23:59 vs Monday 00:00, year boundary).
// 2. Daily duel notifications: "your turn" on create and when the opponent finishes, remind (rate-limited,
//    6 h per duel, not on my own turn), "duel finished" for both on settle.
// 3. Weekly XP: the duel's XP lands in /leagues/me (group placement) and /me.weeklyXp; daily XP cap.
// 4. Leaderboard "weekly" scope = real rating growth this week.
// 5. Simulated week rollover: 6 players in one group of a past week → the week-end job (the server's, when
//    LEAGUE_SWEEP_MS is short, else called here) ranks them, promotes 2 / demotes 1, notifies, history; idempotent;
//    the next week places the promoted player in the new tier.
import { and, eq, inArray } from "drizzle-orm";
import { db, pool, schema } from "../src/db/index.js";
import { awardXp, closeDueGroups, grantXp, zoneCounts } from "../src/leagues/leagues.js";
import { dayKey, weekOf } from "../src/leagues/week.js";
import { config } from "../src/config.js";

const BASE = process.env.BASE_URL ?? "http://localhost:4000";
const SWEEP_MS = Number(process.env.LEAGUE_SWEEP_MS ?? 60_000);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const DAY = 86_400_000;

function check(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`  ok  ${msg}`);
}

async function login(username: string) {
  const r = await fetch(`${BASE}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username }) });
  if (!r.ok) throw new Error(`login ${username}: ${r.status}`);
  return (await r.json()) as { token: string; user: { id: string; username: string } };
}

type Res = { status: number; body: any };
function client(token: string) {
  const call = async (method: string, path: string, body?: unknown): Promise<Res> => {
    const r = await fetch(`${BASE}/api${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  return { get: (p: string) => call("GET", p), post: (p: string, b: unknown = {}) => call("POST", p, b) };
}
type Client = ReturnType<typeof client>;

const questionById = async (id: string) => (await db.query.questions.findFirst({ where: eq(schema.questions.id, id) }))!;

async function play(c: Client, duelId: string, right: boolean) {
  for (;;) {
    const nx = await c.post(`/daily/${duelId}/next`);
    if (nx.status !== 200) throw new Error(`next ${nx.status} ${JSON.stringify(nx.body)}`);
    if (nx.body.done) return nx.body;
    const q = await questionById(nx.body.question.id);
    const pick = right ? q.correctAnswer : [q.options.find((o) => !q.correctAnswer.includes(o.id))!.id];
    const a = await c.post(`/daily/${duelId}/answer`, { questionId: q.id, answer: pick, confident: false });
    if (a.status !== 200) throw new Error(`answer ${a.status} ${JSON.stringify(a.body)}`);
    if (a.body.done) return a.body;
  }
}

const notes = async (c: Client) => (await c.get("/notifications?limit=50")).body.items as { kind: string; text: string; href: string; read: boolean }[];

async function main() {
  const tag = Date.now().toString(36).slice(-5);

  console.log("1) week calendar (Asia/Tashkent)");
  check(weekOf(new Date("2026-12-02T12:00:00Z")).key === "2026-W49", "2026-12-02 is in 2026-W49");
  check(weekOf(new Date("2026-12-06T18:59:59Z")).key === "2026-W49", "Sunday 23:59:59 Tashkent is still W49");
  check(weekOf(new Date("2026-12-06T19:00:00Z")).key === "2026-W50", "Monday 00:00 Tashkent (Sun 19:00 UTC) starts W50");
  check(weekOf(new Date("2026-12-06T19:00:00Z")).start.toISOString() === "2026-12-06T19:00:00.000Z", "week start = Monday 00:00 Tashkent");
  check(weekOf(new Date("2027-01-01T12:00:00Z")).key === "2026-W53", "2027-01-01 belongs to ISO 2026-W53");
  check(weekOf(new Date("2027-01-04T00:00:00Z")).key === "2027-W01", "2027-01-04 is 2027-W01");
  check(dayKey(new Date("2026-12-02T19:30:00Z")) === "2026-12-03", "day bucket follows Tashkent midnight");

  const [la, lb, lc] = await Promise.all([login(`lg_a_${tag}`), login(`lg_b_${tag}`), login(`lg_c_${tag}`)]);
  const A = client(la.token);
  const B = client(lb.token);
  const C = client(lc.token);

  console.log("2) daily duel notifications");
  const before = await A.get("/leagues/me");
  check(before.status === 200 && before.body.groupId === null && before.body.myXp === 0 && before.body.tierName === "Bronza", "new player: Bronza, no group, 0 XP");
  const created = await A.post("/daily", { subjectId: "math", opponent: lb.user.username, rated: true });
  check(created.status === 201, "A creates a rated daily duel vs B");
  const d = created.body.duelId as string;
  check(created.body.remindAt === null, "no remind while it's my turn");
  let nb = await notes(B);
  check(nb.some((n) => n.kind === "daily_turn" && n.text.includes(la.user.username) && n.text.includes("chaqirdi") && n.href === "/daily-duels"), "B: daily_turn (challenged)");
  check((await B.post(`/daily/${d}/remind`)).status === 409, "B can't remind on their own turn → 409");
  check((await A.post(`/daily/${d}/remind`)).status === 409, "A can't remind before finishing → 409");

  await play(A, d, true);
  nb = await notes(B);
  check(nb.some((n) => n.kind === "daily_turn" && n.text.includes("yechib bo‘ldi")), "B: daily_turn (opponent finished their set)");
  const infoA = await A.get(`/daily/${d}`);
  check(infoA.body.turn === "opponent" && infoA.body.remindAt <= Date.now(), "A's turn is done; remind available now");
  const r1 = await A.post(`/daily/${d}/remind`);
  check(r1.status === 200 && r1.body.remindAt > Date.now() + 5.9 * 3_600_000, "A reminds B; next remind in 6 h");
  nb = await notes(B);
  check(nb.some((n) => n.kind === "daily_turn" && n.text.includes("eslatmoqda")), "B: daily_turn (reminder)");
  const r2 = await A.post(`/daily/${d}/remind`);
  check(r2.status === 429 && r2.body.error === "too_soon" && r2.body.retryAt === r1.body.remindAt, "second remind → 429 too_soon + retryAt");
  await db.update(schema.dailySeats).set({ remindedAt: new Date(Date.now() - 6 * 3_600_000 - 1000) }).where(and(eq(schema.dailySeats.duelId, d), eq(schema.dailySeats.userId, lb.user.id)));
  check((await A.post(`/daily/${d}/remind`)).status === 200, "after 6 h the remind works again");

  await play(B, d, false);
  const [na, nb2] = [await notes(A), await notes(B)];
  for (const [who, list] of [["A", na], ["B", nb2]] as const) {
    check(list.some((n) => n.kind === "duel_result" && n.href === `/duel/${d}/result` && !n.read), `${who}: duel_result (unread) on settle`);
  }
  check(na.find((n) => n.kind === "duel_result")!.text.startsWith("G‘alaba"), "A's result text says win");

  console.log("3) weekly XP + league placement");
  const dp = await db.select().from(schema.duelPlayers).where(eq(schema.duelPlayers.duelId, d));
  const xpA = dp.find((p) => p.userId === la.user.id)!.xp;
  const xpB = dp.find((p) => p.userId === lb.user.id)!.xp;
  check(xpA === 20 && xpB === 10, "duel XP: winner 20, loser 10");
  const sa = (await A.get("/leagues/me")).body;
  check(sa.groupId && sa.myXp === 20 && sa.todayXp === 20 && sa.dailyCap === config.XP_DAILY_CAP, "A placed in a group with 20 weekly XP");
  check(sa.week === weekOf(new Date()).key && sa.endsAt - sa.startsAt === 7 * DAY, "standing is for the current Tashkent week");
  check(sa.rows.length <= sa.capacity && sa.rows.some((r: any) => r.isMe && r.rank === sa.myRank), "group table has me at my rank");
  const zc = zoneCounts(sa.rows.length, sa.tier);
  check(sa.promoteCount === zc.promote && sa.demoteCount === zc.demote && sa.rows[0].zone === "promote", "zones follow the group size");
  check(sa.rows.every((r: any, i: number) => i === 0 || sa.rows[i - 1].xp >= r.xp), "rows sorted by XP");
  const me = (await A.get("/me")).body;
  check(me.weeklyXp === 20 && me.leagueName === "Bronza", "/me has weeklyXp and leagueName");
  check((await A.get(`/users/${lb.user.username}`)).body.weeklyXp === 10, "/users/:username has weeklyXp");

  // Daily cap
  check((await grantXp(lc.user.id, 990)) === 990, "C earns 990 XP");
  check((await grantXp(lc.user.id, 50)) === config.XP_DAILY_CAP - 990, "next grant is capped at the daily limit");
  check((await grantXp(lc.user.id, 5)) === 0, "nothing more today");
  const sc = (await C.get("/leagues/me")).body;
  check(sc.myXp === config.XP_DAILY_CAP && sc.todayXp === config.XP_DAILY_CAP, "C at the cap in /leagues/me");
  check((await grantXp(lc.user.id, 30, new Date(Date.now() + DAY))) === 30, "the cap resets the next (Tashkent) day");

  console.log("4) leaderboard: weekly rating growth");
  // New players are provisional (RD > 110) and hidden from boards; pretend they have a settled rating.
  await db
    .update(schema.ratings)
    .set({ rd: 80 })
    .where(and(inArray(schema.ratings.userId, [la.user.id, lb.user.id, lc.user.id]), eq(schema.ratings.subjectId, "math"), eq(schema.ratings.mode, "daily")));
  const lbw = await A.get("/leaderboard?subject=math&mode=daily&scope=weekly&limit=100");
  const rowA = lbw.body.find((r: any) => r.id === la.user.id);
  const rowB = lbw.body.find((r: any) => r.id === lb.user.id);
  const ratingA = (await db.query.ratings.findFirst({ where: and(eq(schema.ratings.userId, la.user.id), eq(schema.ratings.subjectId, "math"), eq(schema.ratings.mode, "daily")) }))!;
  const startA = dp.find((p) => p.userId === la.user.id)!.ratingBefore;
  check(rowA && rowB, "both players listed in the weekly board");
  check(rowA.growth === Math.round(ratingA.rating - startA) && rowA.growth > 0 && rowB.growth < 0, `growth A ${rowA.growth}, B ${rowB.growth}`);
  check(lbw.body.every((r: any, i: number) => i === 0 || lbw.body[i - 1].growth >= r.growth), "weekly board sorted by growth");
  check(!lbw.body.some((r: any) => r.id === lc.user.id), "players without a rated game this week are not listed");
  const all = await A.get("/leaderboard?subject=math&mode=daily&scope=all&limit=100");
  check(all.body.find((r: any) => r.id === la.user.id)?.growth === rowA.growth, "other scopes also report growth");

  console.log("5) simulated week rollover");
  // A random past week so reruns never share a group; tier 2 (Oltin) so both promotion and demotion apply.
  const past = new Date(Date.UTC(1990 + Math.floor(Math.random() * 30), Math.floor(Math.random() * 12), 10, 8));
  const w = weekOf(past);
  const players = await Promise.all([1, 2, 3, 4, 5, 6].map((i) => login(`lg_w${i}_${tag}`)));
  await db.update(schema.users).set({ leagueTier: 2 }).where(inArray(schema.users.id, players.map((p) => p.user.id)));
  // One transaction, so the server's job can't close the (already due) group between grants.
  const granted = await db.transaction(async (tx) => {
    const out: number[] = [];
    for (const [i, p] of players.entries()) out.push(await awardXp(tx, p.user.id, 60 - i * 10, new Date(past.getTime() + i * 60_000)));
    return out;
  });
  check(granted.join() === "60,50,40,30,20,10", `six players earn 60…10 XP in ${w.key}`);
  const members = await db.select().from(schema.leagueMembers).where(eq(schema.leagueMembers.week, w.key));
  const groupIds = [...new Set(members.filter((m) => players.some((p) => p.user.id === m.userId)).map((m) => m.groupId))];
  check(groupIds.length === 1, "all six share one group");
  const groupId = groupIds[0];
  check(zoneCounts(6, 2).promote === 2 && zoneCounts(6, 2).demote === 1, "6 players: 2 up, 1 down");

  if (SWEEP_MS <= 5000) {
    for (let t = 0; t < 20; t++) {
      const g = await db.query.leagueGroups.findFirst({ where: eq(schema.leagueGroups.id, groupId) });
      if (g?.closedAt) break;
      await sleep(500);
    }
  } else {
    await closeDueGroups(new Date());
  }
  const g = await db.query.leagueGroups.findFirst({ where: eq(schema.leagueGroups.id, groupId) });
  check(g?.closedAt, SWEEP_MS <= 5000 ? "the server's week-end job closed the past week's group" : "week-end job closed the past week's group");
  const tiers = await db.select({ id: schema.users.id, t: schema.users.leagueTier }).from(schema.users).where(inArray(schema.users.id, players.map((p) => p.user.id)));
  const tierOf = (i: number) => tiers.find((x) => x.id === players[i].user.id)!.t;
  check(tierOf(0) === 3 && tierOf(1) === 3, "ranks 1–2 promoted to Safir");
  check(tierOf(2) === 2 && tierOf(3) === 2 && tierOf(4) === 2, "ranks 3–5 stay in Oltin");
  check(tierOf(5) === 1, "rank 6 demoted to Kumush");
  const ms = await db.select().from(schema.leagueMembers).where(eq(schema.leagueMembers.groupId, groupId));
  check(players.every((p, i) => ms.find((m) => m.userId === p.user.id)?.finalRank === i + 1), "final ranks stored");

  const P1 = client(players[0].token);
  const P6 = client(players[5].token);
  const h1 = (await P1.get("/leagues/history")).body;
  check(h1.length === 1 && h1[0].week === w.key && h1[0].result === "promoted" && h1[0].rank === 1 && h1[0].groupSize === 6 && h1[0].newTierName === "Safir", "history: promoted from rank 1");
  const s1 = (await P1.get("/leagues/me")).body;
  check(s1.tierName === "Safir" && s1.groupId === null && s1.lastResult?.week === w.key, "/leagues/me: new tier, no group yet this week, lastResult set");
  check((await notes(P1)).some((n) => n.kind === "league" && n.text.includes("Safir ligasiga ko‘tarildingiz") && n.href === "/league"), "P1: league notification (promoted)");
  check((await notes(P6)).some((n) => n.kind === "league" && n.text.includes("Kumush ligasiga tushdingiz")), "P6: league notification (demoted)");
  check((await notes(client(players[2].token))).some((n) => n.kind === "league" && n.text.includes("qoldingiz")), "P3: league notification (stayed)");

  await closeDueGroups(new Date());
  const tiers2 = await db.select({ id: schema.users.id, t: schema.users.leagueTier }).from(schema.users).where(inArray(schema.users.id, players.map((p) => p.user.id)));
  check(JSON.stringify(tiers2.sort((a, b) => a.id.localeCompare(b.id))) === JSON.stringify(tiers.sort((a, b) => a.id.localeCompare(b.id))), "running the job again changes nothing");
  check((await notes(P1)).filter((n) => n.kind === "league").length === 1, "no duplicate league notification");

  await grantXp(players[0].user.id, 15, new Date(past.getTime() + 7 * DAY));
  const next = await db.query.leagueMembers.findFirst({ where: and(eq(schema.leagueMembers.week, weekOf(new Date(past.getTime() + 7 * DAY)).key), eq(schema.leagueMembers.userId, players[0].user.id)) });
  check(next?.tier === 3, "the following week places P1 in the Safir tier");

  console.log("ALL OK");
}

main()
  .then(() => pool.end())
  .catch(async (e) => {
    console.error(e);
    await pool.end();
    process.exit(1);
  });
