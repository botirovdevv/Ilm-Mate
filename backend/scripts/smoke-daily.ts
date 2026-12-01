// End-to-end smoke test for daily (async) duels over REST. Run with the server up:  pnpm smoke:daily
// The expiry-job case waits for the server's sweep: start the server with a short DAILY_SWEEP_MS
// (e.g. `DAILY_SWEEP_MS=2000 pnpm dev`) and run this script with the same value.
// Time is simulated by moving `served_at` / `deadline` / `started_at` into the past in the test database.
// 1. Friend duel: A plays all 10 (correct), B plays (wrong) incl. a per-question timeout and a late answer
//    → finished, A wins, daily rating + history + XP, anti-cheat ran, Result/Review record via REST.
// 2. Timeout: B never plays; deadline passes → the expiry job settles it, A wins by "timeout".
// 3. Partial: A plays 2 of 10 and runs out of time, B completes → settled on read, "completed".
// 4. Nobody plays → aborted "expired". Decline before playing → aborted "declined". Resign mid-set → loss.
// 5. Random matching: A opens a seek, B joins it; an unjoined seek gets a bot after DAILY_SEEK_BOT_HOURS.
// 6. Bot by username, error cases.
import { and, eq } from "drizzle-orm";
import { db, pool, schema } from "../src/db/index.js";

const BASE = process.env.BASE_URL ?? "http://localhost:4000";
const SWEEP_MS = Number(process.env.DAILY_SWEEP_MS ?? 60_000);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const HOUR = 3_600_000;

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

const correctOf = async (questionId: string) => (await db.query.questions.findFirst({ where: eq(schema.questions.id, questionId) }))!;

/** Plays `count` questions (or all): right = pick the correct option, else a wrong one. */
async function play(c: Client, duelId: string, right: boolean, count = Infinity) {
  let n = 0;
  while (n < count) {
    const nx = await c.post(`/daily/${duelId}/next`);
    if (nx.status !== 200) throw new Error(`next ${nx.status} ${JSON.stringify(nx.body)}`);
    if (nx.body.done) return nx.body;
    const q = await correctOf(nx.body.question.id);
    const pick = right ? q.correctAnswer : [q.options.find((o) => !q.correctAnswer.includes(o.id))!.id];
    const a = await c.post(`/daily/${duelId}/answer`, { questionId: q.id, answer: pick, confident: false });
    if (a.status !== 200) throw new Error(`answer ${a.status} ${JSON.stringify(a.body)}`);
    n++;
    if (a.body.done) return a.body;
  }
  return null;
}

const seat = (duelId: string, userId: string) => and(eq(schema.dailySeats.duelId, duelId), eq(schema.dailySeats.userId, userId));
const expireTurn = (duelId: string, userId: string) => db.update(schema.dailySeats).set({ deadline: new Date(Date.now() - 1000) }).where(seat(duelId, userId));
const dailyRating = (userId: string, subjectId: string) =>
  db.query.ratings.findFirst({ where: and(eq(schema.ratings.userId, userId), eq(schema.ratings.subjectId, subjectId), eq(schema.ratings.mode, "daily")) });

async function main() {
  const tag = Date.now().toString(36).slice(-5);
  const [la, lb, lc] = await Promise.all([login(`dly_a_${tag}`), login(`dly_b_${tag}`), login(`dly_c_${tag}`)]);
  const A = client(la.token);
  const B = client(lb.token);
  const C = client(lc.token);
  const xpBefore = (await db.query.users.findFirst({ where: eq(schema.users.id, la.user.id) }))!.xp;

  console.log("errors");
  check((await A.post("/daily", { subjectId: "math", opponent: la.user.username })).status === 400, "challenging yourself → 400");
  check((await A.post("/daily", { subjectId: "math", opponent: "nobody_zz_" + tag })).status === 404, "unknown username → 404");
  check((await A.post("/daily", { subjectId: "chemistry" })).status === 400, "unknown subject → 400");
  check((await A.get("/daily/00000000-0000-0000-0000-000000000000")).status === 404, "unknown duel → 404");

  console.log("1) friend daily duel, full play");
  const created = await A.post("/daily", { subjectId: "math", opponent: lb.user.username, rated: true });
  check(created.status === 201 && created.body.turn === "me" && created.body.opponent?.username === lb.user.username, "A creates a rated daily duel vs B");
  const d1 = created.body.duelId as string;
  check(created.body.totalQuestions === 10 && created.body.secondsPerQuestion === 90, "10 questions × 90 s");
  check(Math.abs(created.body.deadline - Date.now() - 24 * HOUR) < 60_000, "A's deadline is 24 h away");
  const listB = await B.get("/daily");
  check(listB.body.some((d: any) => d.duelId === d1 && d.turn === "me"), "B sees it in the active list with turn=me");
  check((await C.get(`/daily/${d1}`)).status === 404, "an outsider cannot read it");

  const n1 = await A.post(`/daily/${d1}/next`);
  check(n1.body.done === false && n1.body.index === 0 && !("correctAnswer" in n1.body.question), "next → question 0 without the answer");
  check(n1.body.deadline - n1.body.serverNow > 85_000, "server per-question deadline ≈ 90 s");
  const n1b = await A.post(`/daily/${d1}/next`);
  check(n1b.body.question.id === n1.body.question.id && n1b.body.deadline === n1.body.deadline, "next again (refresh) → same question, same deadline");
  check((await A.post(`/daily/${d1}/answer`, { questionId: "nope", answer: ["a"], confident: false })).status === 409, "answer to the wrong question → 409");
  check((await A.post(`/daily/${d1}/focus-lost`)).status === 200, "focus-lost recorded");
  const q0 = await correctOf(n1.body.question.id);
  const a0 = await A.post(`/daily/${d1}/answer`, { questionId: q0.id, answer: q0.correctAnswer, confident: true });
  check(a0.status === 200 && a0.body.index === 0 && !a0.body.late && !("isCorrect" in a0.body), "answer recorded; correctness not revealed");
  check((await A.post(`/daily/${d1}/answer`, { questionId: q0.id, answer: q0.correctAnswer, confident: false })).status === 409, "answering twice → 409 (no open question)");
  const doneA = await play(A, d1, true);
  check(doneA?.duel.turn === "opponent" && doneA.duel.myScore === 10.5 && doneA.duel.opponentScore === null, "A done: score 10.5 (confident +0.5), turn=opponent, B's score hidden");
  check((await A.get(`/daily/${d1}/result`)).status === 409, "result → 409 while B hasn't played");

  // B: question 1 times out (left the page), question 2 answered late.
  const nb0 = await B.post(`/daily/${d1}/next`);
  await db.update(schema.dailySeats).set({ servedAt: new Date(Date.now() - 120_000) }).where(seat(d1, lb.user.id));
  const nb1 = await B.post(`/daily/${d1}/next`);
  check(nb1.body.index === 1 && nb1.body.question.id !== nb0.body.question.id, "B's expired question is closed as a timeout; next serves question 1");
  await db.update(schema.dailySeats).set({ servedAt: new Date(Date.now() - 95_000) }).where(seat(d1, lb.user.id));
  const q1 = await correctOf(nb1.body.question.id);
  const late = await B.post(`/daily/${d1}/answer`, { questionId: q1.id, answer: q1.correctAnswer, confident: false });
  check(late.body.late === true && late.body.index === 1, "late answer → recorded as timeout (late=true)");
  const doneB = await play(B, d1, false);
  check(doneB?.duel.status === "finished" && doneB.duel.outcome === "loss" && doneB.duel.opponentScore === 10.5, "B done → duel finished at once, B lost");
  const infoA = (await A.get(`/daily/${d1}`)).body;
  check(infoA.turn === "done" && infoA.outcome === "win" && infoA.reason === "completed", "A: win (completed)");
  const rec = await A.get(`/daily/${d1}/result`);
  check(rec.status === 200 && rec.body.mode === "daily" && rec.body.questions.length === 10, "result → DuelRecord with 10 questions (mode daily)");
  check(rec.body.questions.every((q: any) => q.question.correctAnswer.length > 0), "record reveals correct answers after the duel");
  check(rec.body.questions[0].opponent.answer === null && rec.body.questions[1].opponent.answer === null, "B's timeout + late answer stored as unanswered");
  check(rec.body.end.rating.delta > 0 && rec.body.end.xp === 20, `A rating ${rec.body.end.rating.before}→${rec.body.end.rating.after}, +20 XP`);
  check(rec.body.end.integrity?.me.suspicious === true && rec.body.end.integrity.me.reasons.includes("fast_correct"), "anti-cheat ran: A's instant correct answers flagged fast_correct");
  const viaDuels = await B.get(`/duels/${d1}`);
  check(viaDuels.status === 200 && viaDuels.body.end.outcome === "loss" && viaDuels.body.end.rating.delta < 0, "GET /duels/:id from B's side: loss, rating down");
  const ra = await dailyRating(la.user.id, "math");
  check(ra && ra.games === 1 && ra.wins === 1, "A's daily rating row updated (games 1, wins 1)");
  const hist = await db.query.ratingHistory.findFirst({ where: and(eq(schema.ratingHistory.duelId, d1), eq(schema.ratingHistory.userId, la.user.id)) });
  check(hist?.mode === "daily", "rating_history row (mode daily)");
  const xpAfter = (await db.query.users.findFirst({ where: eq(schema.users.id, la.user.id) }))!.xp;
  check(xpAfter === xpBefore + 20, "A's XP +20");
  check((await A.post(`/daily/${d1}/next`)).body.done === true, "next on a finished duel → done");
  check((await A.get("/daily?status=done")).body.some((d: any) => d.duelId === d1), "listed under status=done");

  console.log("2) timeout — B never plays, the expiry job settles it");
  const d2 = (await A.post("/daily", { subjectId: "physics", opponent: lb.user.username })).body.duelId as string;
  await play(A, d2, false, 3);
  await play(A, d2, true);
  await expireTurn(d2, lb.user.id);
  let r2: Res = { status: 0, body: null };
  for (let t = 0; t < SWEEP_MS + 5000 && r2.status !== 200; t += 500) {
    await sleep(500);
    r2 = await A.get(`/duels/${d2}`); // plain record read: does not settle lazily
  }
  check(r2.status === 200 && r2.body.end.outcome === "win" && r2.body.end.reason === "timeout", "expiry job: A wins by timeout");
  check((await B.get(`/daily/${d2}`)).body.outcome === "loss", "B: loss");

  console.log("3) partial — A runs out of time after 2 questions, B completes");
  const d3 = (await A.post("/daily", { subjectId: "history", opponent: lc.user.username, rated: false })).body.duelId as string;
  await play(A, d3, true, 2);
  await play(C, d3, true);
  check((await C.get(`/daily/${d3}`)).body.turn === "opponent", "C done, waiting for A");
  await expireTurn(d3, la.user.id);
  const i3 = (await C.get(`/daily/${d3}`)).body;
  check(i3.status === "finished" && i3.outcome === "win" && i3.reason === "completed" && i3.opponentScore === 2, "settled on read: C wins by score, A scored 2 (A's unplayed questions score 0)");
  check((await dailyRating(lc.user.id, "history"))?.games === 0, "unrated → rating unchanged");

  console.log("4) expired / declined / resign");
  const d4 = (await A.post("/daily", { subjectId: "uzlang", opponent: lc.user.username })).body.duelId as string;
  await expireTurn(d4, la.user.id);
  await expireTurn(d4, lc.user.id);
  const i4 = (await A.get(`/daily/${d4}`)).body;
  check(i4.status === "aborted" && i4.reason === "expired", "nobody played → aborted (expired)");
  const d5 = (await A.post("/daily", { subjectId: "uzlang", opponent: lc.user.username })).body.duelId as string;
  await play(A, d5, true);
  const dec = await C.post(`/daily/${d5}/resign`);
  check(dec.body.status === "aborted" && dec.body.reason === "declined", "C declines before playing → aborted, no result");
  const d6 = (await A.post("/daily", { subjectId: "uzlang", opponent: lc.user.username })).body.duelId as string;
  await play(C, d6, true, 1);
  const res6 = await C.post(`/daily/${d6}/resign`);
  check(res6.body.status === "finished" && res6.body.outcome === "loss" && res6.body.reason === "resign", "C resigns mid-set → loss (resign) before A even played");

  console.log("5) random matching");
  await db.update(schema.duels).set({ status: "aborted", reason: "expired" }).where(and(eq(schema.duels.mode, "daily"), eq(schema.duels.status, "waiting")));
  const seek = await A.post("/daily", { subjectId: "math", rated: false });
  check(seek.status === 201 && seek.body.status === "waiting" && seek.body.opponent === null, "A opens a random seek (no opponent yet)");
  await play(A, seek.body.duelId, true, 1);
  const join = await B.post("/daily", { subjectId: "math", rated: false });
  check(join.body.duelId === seek.body.duelId && join.body.opponent?.username === la.user.username && join.body.status === "active", "B's random request joins A's seek");
  const seek2 = (await A.post("/daily", { subjectId: "physics", rated: false })).body.duelId as string;
  await play(A, seek2, true);
  check((await A.get(`/daily/${seek2}`)).body.turn === "waiting", "A done, still no opponent → turn=waiting");
  await db.update(schema.duels).set({ startedAt: new Date(Date.now() - 13 * HOUR) }).where(eq(schema.duels.id, seek2));
  let i7: any = null;
  for (let t = 0; t < SWEEP_MS + 5000; t += 500) {
    await sleep(500);
    i7 = (await A.get(`/daily/${seek2}`)).body;
    if (i7.status === "finished") break;
  }
  check(i7.status === "finished" && i7.opponent?.isBot && i7.rated === false && i7.outcome, `stale seek → bot ${i7.opponent?.username} joined and played; finished unrated (${i7.outcome})`);

  console.log("6) vs a bot by username");
  const bot = await db.query.users.findFirst({ where: eq(schema.users.role, "bot") });
  const vb = await A.post("/daily", { subjectId: "math", opponent: bot!.username, rated: true });
  check(vb.status === 201 && vb.body.rated === false && vb.body.progress.opponent === vb.body.totalQuestions && vb.body.turn === "me", "bot plays its set at once; never rated");
  const vbDone = await play(A, vb.body.duelId, true);
  check(vbDone?.duel.status === "finished", "after A plays, the bot duel is finished");

  console.log("ALL OK");
  await pool.end();
  process.exit(0);
}

main().catch(async (e) => {
  console.error(e);
  await pool.end().catch(() => {});
  process.exit(1);
});
