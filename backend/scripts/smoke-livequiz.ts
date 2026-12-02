// End-to-end Live Quiz (Kahoot-style) test: host + 3 players over REST + Socket.IO. Server must be running.
//   pnpm smoke:livequiz   (BASE_URL=http://localhost:4000)
// Lobby (join, duplicate nickname, bad nickname, host can't play, kick), question (no answer key leaked, timer,
// early close when all answered, speed scoring + streak), reveal counts, leaderboard, late join refused, podium, saved.
import { io, type Socket } from "socket.io-client";
import { eq } from "drizzle-orm";
import { db, schema } from "../src/db/index.js";

const BASE = process.env.BASE_URL ?? "http://localhost:4000";
const RUN = Date.now().toString(36).slice(-5);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function check(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`  ok  ${msg}`);
}

async function login(username: string) {
  const r = await fetch(`${BASE}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username }) });
  if (!r.ok) throw new Error(`login ${username}: ${r.status}`);
  return (await r.json()) as { token: string; user: { id: string; username: string } };
}

async function client(name: string) {
  const a = await login(`lq${RUN}_${name}`);
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(`${BASE}/api${path}`, { method, headers: { authorization: `Bearer ${a.token}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, body: (await r.json().catch(() => ({}))) as any };
  };
  const s: Socket = io(BASE, { auth: { token: a.token }, transports: ["websocket"] });
  await new Promise<void>((res, rej) => {
    s.on("connect", () => res());
    s.on("connect_error", rej);
  });
  const c = { id: a.user.id, name, s, states: [] as any[], kicked: false, post: (p: string, b: unknown = {}) => call("POST", p, b), get: (p: string) => call("GET", p) };
  s.on("lq.state", (st: any) => c.states.push(st));
  s.on("lq.kicked", () => (c.kicked = true));
  return c;
}

async function until<T>(what: string, fn: () => T | undefined | null | false, ms = 8000): Promise<T> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = fn();
    if (v) return v as T;
    await sleep(50);
  }
  throw new Error(`timeout: ${what}`);
}
const last = (c: { states: any[] }) => c.states[c.states.length - 1];

async function main() {
  const host = await client("host");
  const [p1, p2, p3, p4] = await Promise.all(["ali", "vali", "gani", "kick"].map(client));

  console.log("1. create + lobby");
  check((await host.post("/live", { subjectId: "math", count: 3, timeSec: 10 })).status === 400, "count < 5 refused");
  const cr = await host.post("/live", { subjectId: "math", count: 5, timeSec: 10 });
  check(cr.status === 201 && /^\d{6}$/.test(cr.body.pin) && cr.body.isHost && cr.body.phase === "lobby", `session created, PIN ${cr.body.pin}`);
  const pin = cr.body.pin;
  check((await host.post(`/live/${pin}/join`, { nickname: "Host" })).body.error === "host_cannot_play", "host can't join as a player");
  check((await p1.post(`/live/000000/join`, { nickname: "Ali" })).status === 404, "wrong PIN → 404");
  check((await p1.post(`/live/${pin}/join`, { nickname: "x" })).body.error === "bad_nickname", "too short nickname refused");
  check((await p1.post(`/live/${pin}/join`, { nickname: "fuck you" })).body.error === "nickname_blocked", "rude nickname refused");
  const j1 = await p1.post(`/live/${pin}/join`, { nickname: "Ali" });
  check(j1.status === 200 && j1.body.me.nickname === "Ali", "Ali joined");
  const j2 = await p2.post(`/live/${pin}/join`, { nickname: "ali" });
  check(j2.body.me.nickname === "ali 2", "duplicate nickname gets a number");
  await p3.post(`/live/${pin}/join`, { nickname: "G‘ani" });
  await p4.post(`/live/${pin}/join`, { nickname: "Kick me" });
  await until("host sees 4 players", () => last(host)?.playerCount === 4);
  check(last(host).players.length === 4, "host lobby lists all players");
  host.s.emit("lq.host", { pin, action: "kick", playerId: p4.id });
  await until("kicked", () => p4.kicked);
  check((await p4.post(`/live/${pin}/join`, { nickname: "Again" })).body.error === "kicked", "kicked player can't rejoin");
  p1.s.emit("lq.host", { pin, action: "start" });
  await sleep(300);
  check(last(host).phase === "lobby", "players can't start the game");

  console.log("2. questions");
  host.s.emit("lq.host", { pin, action: "start" });
  const q0 = await until("question 0", () => p1.states.find((s) => s.phase === "question" && s.index === 0));
  check(q0.question && !("correctAnswer" in q0.question) && q0.reveal === null, "question sent without the answer key");
  check(q0.endsAt - q0.serverNow > 8000, "server deadline ~10 s");
  const key0 = (await db.query.questions.findFirst({ where: eq(schema.questions.id, q0.question.id) }))!.correctAnswer[0];
  const wrong0 = q0.question.options.find((o: any) => o.id !== key0).id;
  p1.s.emit("lq.answer", { pin, index: 0, optionId: key0 });
  await sleep(1500);
  p2.s.emit("lq.answer", { pin, index: 0, optionId: key0 });
  p1.s.emit("lq.answer", { pin, index: 0, optionId: wrong0 }); // second answer ignored
  await until("host sees 2 answered", () => last(host)?.answeredCount === 2);
  p3.s.emit("lq.answer", { pin, index: 0, optionId: wrong0 });
  const r0 = await until("reveal after all answered", () => p1.states.find((s) => s.phase === "reveal" && s.index === 0), 3000);
  check(r0.reveal.correct[0] === key0 && r0.reveal.counts[key0] === 2 && r0.reveal.counts[wrong0] === 1, "reveal: answer key + counts");
  check(r0.me.lastCorrect === true && r0.me.lastPoints > 900, `fast correct answer scores high (${r0.me.lastPoints})`);
  const r0b = last(p2);
  check(r0b.me.lastPoints < r0.me.lastPoints && r0b.me.lastPoints >= 500, `slower correct answer scores less (${r0b.me.lastPoints})`);
  check(last(p3).me.lastCorrect === false && last(p3).me.score === 0, "wrong answer: 0 points");
  check(r0.me.answer === key0, "first answer kept, second ignored");

  host.s.emit("lq.host", { pin, action: "next" });
  const lb = await until("leaderboard", () => p1.states.find((s) => s.phase === "leaderboard"));
  check(lb.players[0].nickname === "Ali" && lb.players[0].rank === 1, "leaderboard: Ali first");
  const p5 = await client("late");
  check((await p5.post(`/live/${pin}/join`, { nickname: "Late" })).body.error === "already_started", "late join refused");

  console.log("3. streak, timeout, skip");
  host.s.emit("lq.host", { pin, action: "next" });
  const q1 = await until("question 1", () => p1.states.find((s) => s.phase === "question" && s.index === 1));
  const key1 = (await db.query.questions.findFirst({ where: eq(schema.questions.id, q1.question.id) }))!.correctAnswer[0];
  p1.s.emit("lq.answer", { pin, index: 1, optionId: key1 });
  p1.s.emit("lq.answer", { pin, index: 0, optionId: key0 }); // old question ignored
  await sleep(200);
  host.s.emit("lq.host", { pin, action: "next" }); // host skips the timer
  const r1 = await until("reveal 1", () => p1.states.find((s) => s.phase === "reveal" && s.index === 1));
  check(r1.me.lastPoints > 1000 && r1.me.streak === 2, `streak bonus on the 2nd correct answer (${r1.me.lastPoints})`);
  check(last(p2).me.lastCorrect === false && last(p2).me.streak === 0, "no answer = wrong, streak reset");
  for (let i = 2; i < 5; i++) {
    host.s.emit("lq.host", { pin, action: "next" });
    await until(`leaderboard ${i}`, () => last(host)?.phase === "leaderboard");
    host.s.emit("lq.host", { pin, action: "next" });
    await until(`question ${i}`, () => last(host)?.phase === "question" && last(host).index === i);
    if (i === 2) {
      // Let this one time out (10 s + grace).
      await until("timeout reveal", () => last(host)?.phase === "reveal" && last(host).index === 2, 13000);
      check(true, "question closes by itself when the timer ends");
    } else {
      host.s.emit("lq.host", { pin, action: "next" });
      await until(`reveal ${i}`, () => last(host)?.phase === "reveal");
    }
  }

  console.log("4. end");
  host.s.emit("lq.host", { pin, action: "next" });
  const end = await until("ended", () => p2.states.find((s) => s.phase === "ended"));
  check(end.podium.length === 3 && end.podium[0].nickname === "Ali", "podium: Ali wins");
  check(last(host).players.length === 3, "host sees the full final table");
  await sleep(300);
  const saved = await host.get("/live/history");
  check(saved.body[0]?.players.length === 3 && saved.body[0].questions === 5, "session saved to history");
  check((await p1.post(`/live/${pin}/join`, { nickname: "Ali" })).status === 404, "ended session can't be joined");
  // A new session by the same host replaces nothing that's ended; one open session per host.
  const a = await host.post("/live", { subjectId: "physics", count: 5, timeSec: 20 });
  const b = await host.post("/live", { subjectId: "history", count: 5, timeSec: 30 });
  check((await host.get(`/live/${a.body.pin}`)).body.phase === "ended" && (await host.get(`/live/${b.body.pin}`)).body.phase === "lobby", "a new session closes the host's previous open one");

  console.log("\nALL LIVE QUIZ CHECKS PASSED");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
