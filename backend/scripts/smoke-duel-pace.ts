// Regression test: players move at their own pace, so one can answer a question before the other reaches it.
// The faster player must NOT see the slower one's not-yet-given answer as "wrong" (it arrives later in
// `opponent.answered`), and each side must see the other's real result.
// A answers every question right at once; B answers slowly, right on even questions and wrong on odd ones.
// Run with the server up (same DATABASE_URL as the server):  pnpm smoke:pace
import { io, type Socket } from "socket.io-client";
import { inArray } from "drizzle-orm";
import { db, pool, schema } from "../src/db/index.js";

const BASE = process.env.BASE_URL ?? "http://localhost:4000";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const failures: string[] = [];
const check = (ok: boolean, msg: string) => {
  if (!ok) failures.push(msg);
  console.log(`${ok ? "✓" : "✗"} ${msg}`);
};

async function login(username: string) {
  const r = await fetch(`${BASE}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username }) });
  if (!r.ok) throw new Error(`login ${username}: ${r.status}`);
  return (await r.json()) as { token: string; user: { id: string; username: string } };
}

const keyCache = new Map<string, { correct: string[]; options: string[] }>();
async function keyOf(questionId: string) {
  if (!keyCache.has(questionId)) {
    const [q] = await db.select().from(schema.questions).where(inArray(schema.questions.id, [questionId]));
    keyCache.set(questionId, { correct: q.correctAnswer, options: q.options.map((o) => o.id) });
  }
  return keyCache.get(questionId)!;
}

interface Seen {
  results: any[];
  answered: any[];
  end: any;
  duelId: string;
}

function player(token: string, thinkMs: number, rightOn: (i: number) => boolean) {
  const s: Socket = io(BASE, { auth: { token }, transports: ["websocket"] });
  const seen: Seen = { results: [], answered: [], end: null, duelId: "" };
  const done = new Promise<Seen>((resolve, reject) => {
    s.on("connect_error", reject);
    s.on("match.found", (p: any) => (seen.duelId = p.duelId));
    s.on("question.show", async (p: any) => {
      const k = await keyOf(p.question.id);
      await sleep(thinkMs);
      const answer = rightOn(p.index) ? k.correct : [k.options.find((o) => !k.correct.includes(o))!];
      s.emit("answer.submit", { questionId: p.question.id, answer, confident: false });
    });
    s.on("question.result", (p: any) => seen.results.push(p));
    s.on("opponent.answered", (p: any) => seen.answered.push(p));
    s.on("duel.end", (p: any) => {
      seen.end = p;
      resolve(seen);
      s.close();
    });
  });
  return { s, done };
}

async function main() {
  const [a, b] = await Promise.all([login("aziz_dtm"), login("sardor_07")]);
  const bRight = (i: number) => i % 2 === 0;
  const pa = player(a.token, 150, () => true);
  const pb = player(b.token, 2500, bRight);
  await sleep(300);
  for (const p of [pa, pb]) p.s.emit("queue.join", { subjectId: "math", mode: "blitz", rated: false, language: "uz" });
  const timeout = setTimeout(() => {
    console.error("TIMEOUT");
    process.exit(1);
  }, 120_000);
  const [A, B] = await Promise.all([pa.done, pb.done]);
  clearTimeout(timeout);
  const n = A.results.length;
  check(n > 0 && n === B.results.length, `both saw ${n} results`);

  // My own verdicts are right.
  check(A.results.every((r) => r.me.isCorrect), "A (all right): every own result is correct");
  check(B.results.every((r) => r.me.isCorrect === bRight(r.index)), "B: own results match what B answered");

  // A was faster: B's answer did not exist yet, so it must be null — never a fake "wrong".
  check(A.results.every((r) => r.opponent === null), "A: opponent result is null (pending), not 'wrong'");
  // B was slower: A's real result is already known.
  check(B.results.every((r) => r.opponent?.isCorrect === true), "B: sees A's answers as correct");

  // B's results reach A later through opponent.answered.
  check(A.answered.length === n && A.answered.every((p) => p.isCorrect === bRight(p.index)), "A: opponent.answered carries B's real verdicts");
  check(A.answered.every((p) => !("answer" in p)), "opponent.answered never reveals the picked option");
  check(B.answered.every((p) => p.isCorrect === true), "B: opponent.answered says A was right");
  const bScore = B.end.score.me;
  check(A.answered.at(-1)?.score === bScore, `A: last opponent.answered score = B's final score (${bScore})`);

  // Final scores agree from both sides.
  check(A.end.score.me === B.end.score.opponent && A.end.score.opponent === B.end.score.me, "final scores mirror each other");
  check(A.end.outcome === "win" && B.end.outcome === "loss", `A wins (${A.end.outcome}/${B.end.outcome})`);

  // Stored record agrees.
  const rec = await fetch(`${BASE}/api/duels/${A.duelId}`, { headers: { authorization: `Bearer ${a.token}` } }).then((r) => r.json());
  check(rec.questions.every((q: any) => q.me.isCorrect), "REST: A's answers stored correct");
  check(rec.questions.every((q: any, i: number) => q.opponent.isCorrect === bRight(i)), "REST: B's answers stored as B answered");

  await pool.end();
  if (failures.length) {
    console.error(`\n${failures.length} check(s) failed`);
    process.exit(1);
  }
  console.log("\nall pace checks passed");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
