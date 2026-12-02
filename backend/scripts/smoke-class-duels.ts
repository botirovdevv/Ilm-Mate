// Smoke test for this round of features. Server must be running (`pnpm smoke:classduels`, BASE_URL=…):
// 1. Teacher-run class duels: pair two students → class_duel notifications → both `classduel.ready` → live duel
//    (source "class") → teacher sees live scores in GET …/matches → finished with scores; busy / no_pairs / not_yours /
//    cancel / auto pairing.
// 2. AI Notebook quiz returns exactly the requested count (offline: bank top-up).
// 3. Questions: /questions/ai-draft is 503 without an AI key; a teacher's own question goes straight into the bank;
//    an AI-assisted submission waits as origin "ai" and becomes "community" when a moderator approves it.
// 4. New subjects are accepted by the API (notebook in "chemistry", stats include "sat").
import { io, type Socket } from "socket.io-client";
import { eq, inArray, like } from "drizzle-orm";
import { db, pool, schema } from "../src/db/index.js";

const BASE = process.env.BASE_URL ?? "http://localhost:4000";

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
  return { get: (p: string) => call("GET", p), post: (p: string, b: unknown = {}) => call("POST", p, b), patch: (p: string, b: unknown) => call("PATCH", p, b), del: (p: string) => call("DELETE", p) };
};

const wait = <T>(s: Socket, event: string, pred: (p: any) => boolean = () => true, ms = 15_000) =>
  new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout waiting for ${event}`)), ms);
    const h = (p: any) => {
      if (!pred(p)) return;
      clearTimeout(t);
      s.off(event, h);
      resolve(p);
    };
    s.on(event, h);
  });

async function main() {
  // Fresh users every run (fixed names would carry state between runs).
  await db.delete(schema.users).where(like(schema.users.username, "smoke_cd_%"));
  const [t, a, b, c, mod] = await Promise.all(["smoke_cd_t", "smoke_cd_a", "smoke_cd_b", "smoke_cd_c", "smoke_cd_m"].map(login));
  const RT = rest(t.token), RA = rest(a.token), RB = rest(b.token), RC = rest(c.token), RM = rest(mod.token);
  await db.update(schema.users).set({ role: "moderator" }).where(eq(schema.users.id, mod.user.id));

  console.log("1. class duels");
  await RT.patch("/me", { birthYear: 1990 });
  check((await RT.post("/teacher/enable")).body.role === "teacher", "teacher enabled");
  const cls = (await RT.post("/classes", { name: "Smoke duel 10-A", subjectId: "chemistry" })).body;
  check(cls.subjectId === "chemistry", "class in a new subject (chemistry)");
  for (const R of [RA, RB, RC]) check((await R.post("/classes/join", { code: cls.code })).status === 200, "student joins");

  check((await RA.post(`/classes/${cls.id}/matches`, { mode: "bullet", pairs: [{ a: b.user.id, b: c.user.id }] })).status === 403, "student can't pair (403)");
  let r = await RT.post(`/classes/${cls.id}/matches`, { mode: "bullet", pairs: [{ a: a.user.id, b: a.user.id }] });
  check(r.status === 400 && r.body.error === "same_student", "same student twice → 400");
  r = await RT.post(`/classes/${cls.id}/matches`, { mode: "bullet", pairs: [{ a: a.user.username, b: b.user.username }] });
  check(r.status === 201 && r.body.length === 1 && r.body[0].status === "pending", "teacher pairs A and B by username → pending");
  const match = r.body[0];
  check(match.subjectId === "chemistry" && match.totalQuestions === 5, "match uses the class subject, bullet = 5 questions");
  r = await RT.post(`/classes/${cls.id}/matches`, { mode: "bullet", pairs: [{ a: a.user.id, b: c.user.id }] });
  check(r.status === 409 && r.body.error === "student_busy", "A already paired → 409 student_busy");
  const notes = await db.select().from(schema.notifications).where(inArray(schema.notifications.userId, [a.user.id, b.user.id]));
  check(notes.filter((n) => n.kind === "class_duel" && n.href === `/duel/live?classMatch=${match.id}`).length === 2, "both students got a class_duel notification");
  check((await RC.get(`/class-matches/${match.id}`)).status === 404, "outsider can't read the match");

  const SA = io(BASE, { auth: { token: a.token }, transports: ["websocket"] });
  const SB = io(BASE, { auth: { token: b.token }, transports: ["websocket"] });
  const SC = io(BASE, { auth: { token: c.token }, transports: ["websocket"] });
  const ST = io(BASE, { auth: { token: t.token }, transports: ["websocket"] });
  await Promise.all([SA, SB, SC, ST].map((s) => new Promise((res) => s.once("connect", () => res(null)))));

  const errC = wait<any>(SC, "classduel.error");
  SC.emit("classduel.ready", { matchId: match.id });
  check((await errC).reason === "not_yours", "a classmate not in the pair → not_yours");

  const updT = wait<any>(ST, "classduel.update", (p) => p.id === match.id && p.a.ready);
  SA.emit("classduel.ready", { matchId: match.id });
  const u1 = await updT;
  check(u1.status === "pending" && u1.a.ready && !u1.b.ready, "teacher sees A ready, B waiting");

  // Both play: answer every question with the first option right away.
  const play = (s: Socket) =>
    s.on("question.show", (p: any) => setTimeout(() => s.emit("answer.submit", { questionId: p.question.id, answer: [p.question.options[0].id], confident: false }), 150));
  play(SA);
  play(SB);
  const foundA = wait<any>(SA, "match.found");
  const foundB = wait<any>(SB, "match.found");
  SB.emit("classduel.ready", { matchId: match.id });
  const [fa, fb] = await Promise.all([foundA, foundB]);
  check(fa.duelId === fb.duelId && fa.opponent.id === b.user.id, "both ready → one live duel for A and B");
  check(fa.rated === false, "class duel is unrated by default");

  await wait(SA, "question.show", (p) => p.index >= 2, 30_000);
  r = await RT.get(`/classes/${cls.id}/matches`);
  const live = r.body.find((m: any) => m.id === match.id);
  check(live.status === "live" && live.duelId === fa.duelId, "teacher list: match is live with the duel id");
  check(typeof live.a.score === "number" && typeof live.a.index === "number" && live.a.index >= 1, `teacher sees live progress (A on question ${live.a.index + 1}, score ${live.a.score})`);

  const endA = wait<any>(SA, "duel.end", () => true, 120_000);
  const finished = wait<any>(ST, "classduel.update", (p) => p.id === match.id && p.status === "finished", 120_000);
  await endA;
  const fin = await finished;
  check(fin.a.score !== null && fin.b.score !== null, `finished with scores ${fin.a.score}:${fin.b.score}`);
  const duelRow = await db.query.duels.findFirst({ where: eq(schema.duels.id, fa.duelId) });
  check(duelRow?.source === "class" && duelRow.subjectId === "chemistry", "duel stored with source 'class'");

  r = await RT.post(`/classes/${cls.id}/matches`, { mode: "blitz", auto: true });
  check(r.status === 201 && r.body.length === 1, "auto pairing: 3 free students → 1 pair");
  const pair2 = r.body[0];
  r = await RT.post(`/classes/${cls.id}/matches`, { mode: "blitz", auto: true });
  check(r.status === 409 && r.body.error === "no_pairs", "nobody left to pair → 409 no_pairs");
  check((await RT.del(`/classes/${cls.id}/matches/${pair2.id}`)).status === 200, "teacher cancels a pending pair");
  const someone = pair2.a.user.id === a.user.id ? SA : pair2.a.user.id === b.user.id ? SB : SC;
  const errX = wait<any>(someone, "classduel.error");
  someone.emit("classduel.ready", { matchId: pair2.id });
  check((await errX).reason === "cancelled", "ready on a cancelled pair → cancelled");
  [SA, SB, SC, ST].forEach((s) => s.disconnect());

  console.log("2. notebook quiz size");
  const nb = (await RA.post("/notebooks", { title: "Smoke kimyo", subjectId: "chemistry" })).body;
  await RA.post(`/notebooks/${nb.id}/sources/text`, { name: "matn", text: "Atom yadrosi proton va neytronlardan iborat. Elektronlar yadro atrofida harakatlanadi. ".repeat(5) });
  for (const n of [10, 20]) {
    r = await RA.post(`/notebooks/${nb.id}/quiz`, { count: n });
    check(r.status === 201 && r.body.questions.length === n, `quiz count ${n} → exactly ${n} questions (source=${r.body.source})`);
  }

  console.log("3. questions: AI drafts + policy");
  r = await RA.post("/questions/ai-draft", { subjectId: "biology", count: 3 });
  check(r.status === 503 && r.body.error === "ai_disabled", "ai-draft without an AI key → 503 ai_disabled");
  const uniq = Date.now().toString(36);
  r = await RT.post("/questions", { subjectId: "geography", topic: "Smoke", stem: `Smoke teacher savoli ${uniq}: poytaxt qaysi?`, options: ["A1", "B1", "C1", "D1"], correct: 0, explanation: "Smoke test izohi.", difficulty: "easy", license: "Ilm-Mate" });
  check(r.status === 201 && r.body.status === "approved" && r.body.origin === "verified", "teacher's question goes straight into the bank");
  r = await RA.post("/questions", { subjectId: "sat", topic: "Smoke", stem: `Smoke AI draft ${uniq}: what is 2 + 2?`, options: ["4", "3", "5", "22"], correct: 0, explanation: "Two plus two is four.", difficulty: "easy", license: "Ilm-Mate", aiAssisted: true });
  check(r.status === 201 && r.body.status === "pending" && r.body.origin === "ai", "AI-assisted student question waits as origin ai");
  const qid = r.body.id;
  check((await RM.post(`/mod/questions/${qid}`, { action: "approve" })).status === 200, "moderator approves it");
  const q = await db.query.questions.findFirst({ where: eq(schema.questions.id, qid) });
  check(q?.status === "approved" && q.origin === "community", "approved AI draft becomes origin community (can enter duels)");

  console.log("4. subjects");
  const stats = (await rest().get("/questions/stats")).body as { subjectId: string; n: number }[];
  for (const s of ["english", "geography", "chemistry", "biology", "sat"]) check(stats.some((x) => x.subjectId === s && x.n >= 50), `bank has 50+ approved ${s} questions`);

  await db.delete(schema.questions).where(inArray(schema.questions.id, [qid]));
  console.log("ALL OK");
  await pool.end();
  process.exit(0);
}

main().catch(async (e) => {
  console.error(e);
  await pool.end().catch(() => {});
  process.exit(1);
});
