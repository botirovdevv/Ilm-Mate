// End-to-end smoke test for friend challenges (/d/:code) and rematches. Run with the server up:  pnpm smoke:social
// 1. A creates a link challenge over REST; error cases (not found, own code, host offline, expired) are checked.
// 2. A waits, B accepts → one duel; both play it out; the used code is rejected.
// 3. Rematch: A asks, B declines; A asks again, B accepts → new duel; played out.
// 4. Bot rematch: A plays a bot (resigns), asks for a rematch → the bot accepts at once.
import { io, type Socket } from "socket.io-client";
import { eq } from "drizzle-orm";
import { db, pool, schema } from "../src/db/index.js";

const BASE = process.env.BASE_URL ?? "http://localhost:4000";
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

const rest = (token: string) => ({
  get: (path: string) => fetch(`${BASE}/api${path}`, { headers: { authorization: `Bearer ${token}` } }),
  post: (path: string, body: unknown) =>
    fetch(`${BASE}/api${path}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body) }),
});

/** A socket client that auto-answers questions and lets the test await specific events. */
class Client {
  s: Socket;
  private seen: { event: string; payload: any }[] = [];
  private waiters: { event: string; pred: (p: any) => boolean; resolve: (p: any) => void }[] = [];

  constructor(
    public name: string,
    token: string,
  ) {
    this.s = io(BASE, { auth: { token }, transports: ["websocket"] });
    this.s.onAny((event: string, payload: any) => {
      this.seen.push({ event, payload });
      for (const w of [...this.waiters]) {
        if (w.event === event && w.pred(payload)) {
          this.waiters.splice(this.waiters.indexOf(w), 1);
          w.resolve(payload);
        }
      }
    });
    this.s.on("question.show", async (p: any) => {
      await sleep(200 + Math.random() * 400);
      const opt = p.question.options[Math.floor(Math.random() * p.question.options.length)];
      this.s.emit("answer.submit", { questionId: p.question.id, answer: [opt.id], confident: false });
    });
  }

  connected() {
    return new Promise<void>((resolve, reject) => {
      if (this.s.connected) return resolve();
      this.s.once("connect", () => resolve());
      this.s.once("connect_error", reject);
    });
  }

  /** Resolves with the next `event` (after this call) matching `pred`. */
  next<T = any>(event: string, pred: (p: any) => boolean = () => true, ms = 60_000): Promise<T> {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`${this.name}: timeout waiting for ${event}`)), ms);
      this.waiters.push({ event, pred, resolve: (p) => (clearTimeout(t), resolve(p)) });
    });
  }

  emit(event: string, payload?: unknown) {
    this.s.emit(event, payload);
  }
}

async function main() {
  const [a, b] = await Promise.all([login("smoke_host"), login("smoke_friend")]);
  const A = new Client("A", a.token);
  const B = new Client("B", b.token);
  await Promise.all([A.connected(), B.connected()]);

  console.log("friend challenge");
  const created = await rest(a.token).post("/challenges", { subjectId: "math", mode: "bullet", rated: true });
  check(created.status === 201, "POST /challenges → 201");
  const ch = (await created.json()) as any;
  check(/^[A-Z0-9]{6}$/.test(ch.code) && ch.status === "open" && ch.isMine && ch.from.id === a.user.id, `code ${ch.code} open, isMine for creator`);
  const seenByB = (await (await rest(b.token).get(`/challenges/${ch.code.toLowerCase()}`)).json()) as any;
  check(seenByB.status === "open" && !seenByB.isMine && seenByB.totalQuestions === 5, "GET /challenges/:code (case-insensitive) for friend");
  check((await rest(b.token).get("/challenges/NOPE99")).status === 404, "unknown code → 404");

  let err = B.next("challenge.error");
  B.emit("challenge.accept", { code: "NOPE99" });
  check((await err).reason === "not_found", "accept unknown code → not_found");
  err = A.next("challenge.error");
  A.emit("challenge.accept", { code: ch.code });
  check((await err).reason === "own", "accept own code → own");
  err = B.next("challenge.error");
  B.emit("challenge.accept", { code: ch.code });
  check((await err).reason === "host_offline", "accept before the host waits → host_offline");

  A.emit("challenge.wait", { code: ch.code });
  await sleep(300);
  const mA = A.next("match.found");
  const mB = B.next("match.found");
  B.emit("challenge.accept", { code: ch.code });
  const [fa, fb] = await Promise.all([mA, mB]);
  check(fa.duelId === fb.duelId && fa.opponent.id === b.user.id && fb.opponent.id === a.user.id && fa.rated, "both matched into one rated duel");
  const [endA] = await Promise.all([A.next("duel.end", (p) => p.duelId === fa.duelId), B.next("duel.end", (p) => p.duelId === fa.duelId)]);
  check(endA.duelId === fa.duelId, `link duel finished (${endA.outcome} ${endA.score.me}:${endA.score.opponent})`);
  const rec = (await (await rest(a.token).get(`/duels/${fa.duelId}`)).json()) as any;
  check(rec.questions?.length === 5, "duel record readable over REST");
  const after = (await (await rest(b.token).get(`/challenges/${ch.code}`)).json()) as any;
  check(after.status === "accepted", "challenge status → accepted");
  err = B.next("challenge.error");
  B.emit("challenge.accept", { code: ch.code });
  check((await err).reason === "used", "re-using the code → used");

  // Expired code (forced via the DB).
  const ch2 = (await (await rest(a.token).post("/challenges", { subjectId: "math", mode: "blitz" })).json()) as any;
  await db.update(schema.challenges).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(schema.challenges.code, ch2.code));
  check(((await (await rest(b.token).get(`/challenges/${ch2.code}`)).json()) as any).status === "expired", "GET expired code → status expired");
  err = B.next("challenge.error");
  B.emit("challenge.accept", { code: ch2.code });
  check((await err).reason === "expired", "accept expired code → expired");

  console.log("rematch (human vs human)");
  let offered = B.next("rematch.offered");
  A.emit("rematch.request", { duelId: fa.duelId });
  check((await offered).from.id === a.user.id, "B gets rematch.offered from A");
  const declined = A.next("rematch.declined");
  B.emit("rematch.decline", { duelId: fa.duelId });
  check((await declined).reason === "declined", "B declines → A gets rematch.declined");
  offered = B.next("rematch.offered");
  A.emit("rematch.request", { duelId: fa.duelId });
  await offered;
  const rA = A.next("match.found");
  const rB = B.next("match.found");
  B.emit("rematch.accept", { duelId: fa.duelId });
  const [ra, rb] = await Promise.all([rA, rB]);
  check(ra.duelId === rb.duelId && ra.duelId !== fa.duelId && ra.mode === "bullet" && ra.rated, "accept → new duel, same settings");
  const [re] = await Promise.all([A.next("duel.end", (p) => p.duelId === ra.duelId), B.next("duel.end", (p) => p.duelId === ra.duelId)]);
  check(!!re, `rematch finished (${re.outcome} ${re.score.me}:${re.score.opponent}, rating ${re.rating.before}→${re.rating.after})`);
  const stale = A.next("rematch.declined");
  A.emit("rematch.request", { duelId: fa.duelId });
  check((await stale).reason === "unavailable", "second rematch of the same duel → unavailable");

  console.log("rematch (vs bot)");
  const bm = A.next("match.found");
  A.emit("queue.join", { subjectId: "math", mode: "bullet", rated: false, language: "uz", vsBot: true });
  const botMatch = await bm;
  check(!!botMatch.opponent.isBot, `bot match vs ${botMatch.opponent.username}`);
  let be = A.next("duel.end", (p) => p.duelId === botMatch.duelId);
  A.emit("duel.resign");
  await be;
  const bm2 = A.next("match.found");
  A.emit("rematch.request", { duelId: botMatch.duelId });
  const botRematch = await bm2;
  check(botRematch.duelId !== botMatch.duelId && botRematch.opponent.id === botMatch.opponent.id, "bot accepts the rematch at once (same bot)");
  be = A.next("duel.end", (p) => p.duelId === botRematch.duelId);
  A.emit("duel.resign");
  await be;

  console.log("ALL OK");
  A.s.close();
  B.s.close();
  await pool.end();
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
