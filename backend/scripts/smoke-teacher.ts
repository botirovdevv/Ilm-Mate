// End-to-end smoke test for teacher classes + assignments (PRD §8.8). Server must be running:
//   pnpm smoke:teacher      (BASE_URL=http://localhost:4000 by default)
// 1. Teacher role: create blocked for students → POST /teacher/enable → create class; bank questions teacher-only.
// 2. Join by code (any case, idempotent, own class / bad code), roster, remove student, leave, outsiders get 404.
// 3. Assignments: validation, live `assignment` notification, attempts with server timing and scoring, attempt limit,
//    reveal rules, time limit (late answer + expiry job), teacher can't take it.
// 4. Analytics (per-student, per-topic, weak topics, hardest), leaderboard, per-assignment results + attempts.
// 5. Notebook-quiz assignment, due-soon and due-date notifications (sweep job), in-class duel challenge, deletes.
import { io, type Socket } from "socket.io-client";
import { eq, inArray } from "drizzle-orm";
import { db, pool, schema } from "../src/db/index.js";
import { sweepAssignments } from "../src/teacher/teacher.js";

const BASE = process.env.BASE_URL ?? "http://localhost:4000";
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

const rest = (token?: string) => {
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(`${BASE}/api${path}`, {
      method,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: r.status, body: (await r.json().catch(() => ({}))) as any };
  };
  return {
    get: (p: string) => call("GET", p),
    post: (p: string, b: unknown = {}) => call("POST", p, b),
    patch: (p: string, b: unknown) => call("PATCH", p, b),
    del: (p: string) => call("DELETE", p),
  };
};

function nextNotification(s: Socket, pred: (n: any) => boolean, ms = 10_000) {
  return new Promise<any>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout waiting for notification.new")), ms);
    const on = (n: any) => {
      if (!pred(n)) return;
      clearTimeout(t);
      s.off("notification.new", on);
      resolve(n);
    };
    s.on("notification.new", on);
  });
}

async function main() {
  const [t, s1, s2, s3, out] = await Promise.all(["smoke_tc_t", "smoke_tc_a", "smoke_tc_b", "smoke_tc_c", "smoke_tc_x"].map(login));
  const ids = [t, s1, s2, s3, out].map((u) => u.user.id);
  // Fresh state (re-runnable).
  await db.delete(schema.classes).where(inArray(schema.classes.teacherId, ids));
  await db.delete(schema.classMembers).where(inArray(schema.classMembers.userId, ids));
  await db.delete(schema.notifications).where(inArray(schema.notifications.userId, ids));
  await db.delete(schema.notebooks).where(inArray(schema.notebooks.ownerId, ids));
  await db.update(schema.users).set({ role: "student" }).where(inArray(schema.users.id, ids));

  const RT = rest(t.token);
  const R1 = rest(s1.token);
  const R2 = rest(s2.token);
  const R3 = rest(s3.token);
  const RX = rest(out.token);
  const S1 = io(BASE, { auth: { token: s1.token }, transports: ["websocket"] });
  const S2 = io(BASE, { auth: { token: s2.token }, transports: ["websocket"] });
  await Promise.all([S1, S2].map((s) => new Promise((r) => s.once("connect", () => r(null)))));

  console.log("teacher role + class");
  let r = await RT.post("/classes", { name: "Smoke 9-A", subjectId: "math" });
  check(r.status === 403 && r.body.error === "not_teacher", "student can't create a class (403 not_teacher)");
  check((await rest().post("/teacher/enable")).status === 401, "enable needs a JWT");
  check((await RT.post("/teacher/enable")).body.error === "adult_only", "enable refused without an adult birth year");
  check((await RT.patch("/me", { birthYear: 1990 })).status === 200, "teacher sets birth year");
  r = await RT.post("/teacher/enable");
  check(r.status === 200 && r.body.role === "teacher", "POST /teacher/enable → teacher");
  check((await RT.post("/teacher/enable")).body.role === "teacher", "enable is idempotent");
  check((await RT.get("/me")).body.role === "teacher", "/me shows role teacher");
  r = await RT.post("/classes", { name: "Smoke 9-A", subjectId: "math" });
  check(r.status === 201 && /^[A-Z2-9]{6}$/.test(r.body.code) && r.body.myRole === "teacher" && r.body.studentCount === 0, "create → 201, 6-char code, teacher, 0 students");
  const cls = r.body;
  check((await RT.post("/classes", { name: "x", subjectId: "math" })).status === 400, "name too short → 400");

  r = await RT.get("/teacher/questions?subject=math");
  check(r.status === 200 && r.body.length >= 10 && Array.isArray(r.body[0].correctAnswer), `bank: ${r.body.length} math questions with answers`);
  const bank = new Map<string, any>(r.body.map((q: any) => [q.id, q]));
  check((await R1.get("/teacher/questions?subject=math")).status === 403, "bank is teacher-only");
  r = await RT.get(`/teacher/questions?subject=math&topic=${encodeURIComponent("Logarifmlar")}`);
  check(r.body.length > 0 && r.body.every((q: any) => q.topic === "Logarifmlar"), "bank filter by topic");

  console.log("join / roster / remove / leave");
  r = await R1.post("/classes/join", { code: cls.code.toLowerCase() });
  check(r.status === 200 && r.body.id === cls.id && r.body.myRole === "student" && r.body.studentCount === 1, "join with the code (lower case) → student");
  check((await R1.post("/classes/join", { code: cls.code })).body.studentCount === 1, "join again is idempotent");
  check((await RT.post("/classes/join", { code: cls.code })).body.error === "own_class", "teacher can't join own class (409)");
  check((await R1.post("/classes/join", { code: "ZZZZZZ" })).status === 404, "unknown code → 404");
  await R2.post("/classes/join", { code: cls.code });
  await R3.post("/classes/join", { code: cls.code });
  r = await R1.get("/classes");
  check(r.body.some((c: any) => c.id === cls.id && c.myRole === "student" && c.teacher.id === t.user.id), "student's /classes lists the class with the teacher");
  check((await RT.get("/classes?role=teacher")).body.map((c: any) => c.id).includes(cls.id), "teacher's /classes?role=teacher");
  check((await RX.get(`/classes/${cls.id}`)).status === 404, "outsider → 404");
  check((await RX.get(`/classes/not-a-uuid`)).status === 404, "bad id → 404");
  r = await RT.get(`/classes/${cls.id}/students`);
  check(r.status === 200 && r.body.length === 3 && r.body[0].rating > 0 && r.body[0].accuracy === null, "roster: 3 students, rating, no accuracy yet");
  check((await R1.get(`/classes/${cls.id}/students`)).status === 403, "roster is teacher-only");
  check((await RT.del(`/classes/${cls.id}/students/${s3.user.id}`)).body.ok, "teacher removes a student");
  check((await R3.get(`/classes/${cls.id}`)).status === 404, "removed student → 404");
  check((await RT.del(`/classes/${cls.id}/students/${s3.user.id}`)).body.error === "not_member", "remove again → 404 not_member");
  await R3.post("/classes/join", { code: cls.code });
  check((await R3.post(`/classes/${cls.id}/leave`)).body.ok && (await RT.get(`/classes/${cls.id}`)).body.studentCount === 2, "student leaves → 2 students");
  check((await RT.post(`/classes/${cls.id}/leave`)).body.error === "teacher_cannot_leave", "teacher can't leave");
  check((await RT.patch(`/classes/${cls.id}`, { name: "Smoke 9-B" })).body.name === "Smoke 9-B", "rename");

  console.log("assignments: create + notifications");
  const due = Date.now() + 2 * 24 * HOUR;
  check((await RT.post(`/classes/${cls.id}/assignments`, { title: "Eski", questionIds: ["m1"], dueAt: Date.now() - 1000 })).body.error === "bad_due", "past due → 400 bad_due");
  check((await RT.post(`/classes/${cls.id}/assignments`, { title: "Yo‘q", questionIds: ["nope"], dueAt: due })).body.error === "unknown_questions", "unknown question → 400");
  check((await RT.post(`/classes/${cls.id}/assignments`, { title: "Ikki", questionIds: ["m1"], notebookQuizId: "x", dueAt: due })).status === 400, "both sources → 400");
  check((await R1.post(`/classes/${cls.id}/assignments`, { title: "Men", questionIds: ["m1"], dueAt: due })).status === 403, "student can't create");
  const live = nextNotification(S1, (n) => n.kind === "assignment");
  r = await RT.post(`/classes/${cls.id}/assignments`, { title: "Uy vazifasi 1", questionIds: ["m1", "m2", "m3"], dueAt: due, maxAttempts: 2, timeLimitSec: 600 });
  check(r.status === 201 && r.body.questionCount === 3 && r.body.topic === bank.get("m1").topic && r.body.missing.length === 2 && r.body.doneCount === 0, "create → 201, 3 questions, 2 missing");
  const A1 = r.body;
  const n1 = await live;
  check(n1.href === `/assignments/${A1.id}` && n1.text.includes("Uy vazifasi 1") && !n1.read, `live notification: "${n1.text}"`);
  r = await R1.get(`/classes/${cls.id}/assignments`);
  check(r.body[0].my.canStart && r.body[0].my.attemptsUsed === 0 && r.body[0].missing === undefined, "student view: canStart, no roster");
  check((await R1.get("/classes")).body.find((c: any) => c.id === cls.id).todoCount === 1, "todoCount 1");
  check((await R1.get("/assignments")).body.some((a: any) => a.id === A1.id), "GET /assignments lists my open assignments");

  console.log("attempt 1: server timing + scoring");
  check((await RT.post(`/assignments/${A1.id}/start`)).body.error === "teacher", "teacher can't take it");
  check((await R1.post(`/assignments/${A1.id}/next`)).body.error === "no_attempt", "next before start → 409 no_attempt");
  r = await R1.post(`/assignments/${A1.id}/start`);
  check(!r.body.done && r.body.index === 0 && r.body.number === 1 && r.body.total === 3 && r.body.question.correctAnswer === undefined, "start → question 1/3, no answer leaked");
  check(Math.abs(r.body.deadline - (Date.now() + 600_000)) < 5000 && r.body.windowMs === 600_000, "deadline = start + 10 min");
  const q0 = r.body.question;
  check((await R1.post(`/assignments/${A1.id}/start`)).body.question.id === q0.id, "start again resumes the same question");
  check((await R1.post(`/assignments/${A1.id}/next`)).body.question.id === q0.id, "next = same open question");
  check((await R1.post(`/assignments/${A1.id}/answer`, { questionId: "m9", answer: ["a"] })).body.error === "wrong_question", "wrong question → 409");
  const right = (id: string) => bank.get(id).correctAnswer as string[];
  const wrong = (id: string) => [bank.get(id).options.find((o: any) => !right(id).includes(o.id)).id];
  r = await R1.post(`/assignments/${A1.id}/answer`, { questionId: "m1", answer: right("m1") });
  check(r.body.index === 0 && !r.body.done && r.body.result === undefined && r.body.correct === undefined, "answer 1 → recorded, correctness hidden");
  check((await R1.post(`/assignments/${A1.id}/answer`, { questionId: "m2", answer: right("m2") })).body.error === "no_open_question", "answer without serving → 409 no_open_question");
  await R1.post(`/assignments/${A1.id}/next`);
  await R1.post(`/assignments/${A1.id}/answer`, { questionId: "m2", answer: wrong("m2") });
  await R1.post(`/assignments/${A1.id}/next`);
  r = await R1.post(`/assignments/${A1.id}/answer`, { questionId: "m3", answer: right("m3") });
  let res = r.body.result;
  check(r.body.done && res.correct === 2 && res.total === 3 && res.percent === 67 && res.reason === "completed", "done → 2/3 (67%)");
  check(!res.revealed && res.attemptsLeft === 1 && res.items.every((i: any) => i.correctAnswer === undefined) && res.items[1].correct === false, "not revealed with an attempt left");
  r = await R1.get("/notifications?limit=20");
  const graded = r.body.items.find((n: any) => n.kind === "assignment" && n.text.includes("baholandi"));
  check(graded && graded.read && graded.text.includes("2/3"), `graded notification stored as read: "${graded?.text}"`);
  r = await R1.post(`/assignments/${A1.id}/next`);
  check(r.body.done && r.body.result.percent === 67, "next after finishing → latest result");

  console.log("attempt 2 + limits + reveal");
  r = await R1.get(`/assignments/${A1.id}`);
  check(r.body.my.attemptsUsed === 1 && r.body.my.best === 67 && r.body.my.canStart, "my: 1 used, best 67, can start");
  r = await R1.post(`/assignments/${A1.id}/start`);
  check(r.body.number === 2 && r.body.index === 0, "attempt 2 starts at question 1");
  for (const id of ["m1", "m2", "m3"]) {
    if (id !== "m1") await R1.post(`/assignments/${A1.id}/next`);
    r = await R1.post(`/assignments/${A1.id}/answer`, { questionId: id, answer: right(id) });
  }
  res = r.body.result;
  check(res.percent === 100 && res.best === 100 && res.attemptsLeft === 0 && res.revealed && res.items[0].correctAnswer?.length === 1 && typeof res.items[0].explanation === "string", "3/3, no attempts left → revealed");
  check((await R1.post(`/assignments/${A1.id}/start`)).body.error === "no_attempts_left", "third start → 409 no_attempts_left");
  r = await R1.get(`/assignments/${A1.id}/attempts`);
  check(r.body.length === 2 && r.body.every((x: any) => x.revealed), "my attempts: 2, now revealed");
  // S2: one attempt, 1/3.
  await R2.post(`/assignments/${A1.id}/start`);
  await R2.post(`/assignments/${A1.id}/answer`, { questionId: "m1", answer: wrong("m1") });
  await R2.post(`/assignments/${A1.id}/next`);
  await R2.post(`/assignments/${A1.id}/answer`, { questionId: "m2", answer: wrong("m2") });
  await R2.post(`/assignments/${A1.id}/next`);
  r = await R2.post(`/assignments/${A1.id}/answer`, { questionId: "m3", answer: right("m3") });
  check(r.body.result.percent === 33 && !r.body.result.revealed, "S2: 1/3 (33%), not revealed");

  console.log("time limit: late answer + expiry job");
  r = await RT.post(`/classes/${cls.id}/assignments`, { title: "Tezkor", questionIds: ["m4", "m5"], dueAt: due, timeLimitSec: 60 });
  const A2 = r.body;
  check(A2.timeLimitSec === 60 && A2.maxAttempts === 1, "A2: 60 s limit, 1 attempt");
  r = await R2.post(`/assignments/${A2.id}/start`);
  check(Math.abs(r.body.deadline - (Date.now() + 60_000)) < 5000, "deadline = start + 60 s");
  await db.update(schema.assignmentAttempts).set({ deadline: new Date(Date.now() - 5000) }).where(eq(schema.assignmentAttempts.userId, s2.user.id));
  r = await R2.post(`/assignments/${A2.id}/answer`, { questionId: "m4", answer: right("m4") });
  check(r.body.late && r.body.done && r.body.result.reason === "timeout" && r.body.result.correct === 0 && r.body.result.revealed, "late answer → timeout 0/2, revealed (no attempts left)");
  await R1.post(`/assignments/${A2.id}/start`);
  await R1.post(`/assignments/${A2.id}/answer`, { questionId: "m4", answer: right("m4") });
  await db
    .update(schema.assignmentAttempts)
    .set({ deadline: new Date(Date.now() - 5000) })
    .where(eq(schema.assignmentAttempts.userId, s1.user.id));
  await sweepAssignments();
  r = await R1.get(`/assignments/${A2.id}/attempts`);
  check(r.body.length === 1 && r.body[0].reason === "timeout" && r.body[0].correct === 1 && r.body[0].items[1].answer === null, "job closes the expired attempt: 1/2, unanswered = null");
  r = await R1.get("/notifications?limit=20");
  check(r.body.items.some((n: any) => n.text.includes("«Tezkor» baholandi") && !n.read), "job's graded notification is unread");

  console.log("analytics / leaderboard / results");
  r = await RT.get(`/classes/${cls.id}/analytics`);
  const an = r.body;
  check(an.studentCount === 2 && an.assignmentCount === 2 && an.donePct === 100, `analytics: 2 students, 2 assignments, done ${an.donePct}%`);
  const foiz = an.topics.find((x: any) => x.topic === bank.get("m2").topic);
  check(foiz && foiz.answered === 3 && foiz.correct === 1 && foiz.accuracy === 33, `topic ${foiz?.topic}: 1/3 → 33%`);
  check(an.weakTopics.includes(foiz.topic) && an.topics[0].accuracy <= an.topics[an.topics.length - 1].accuracy, "weak topics + lowest accuracy first");
  check(an.hardest.length > 0 && an.hardest[0].wrongPct >= an.hardest[an.hardest.length - 1].wrongPct && an.hardest[0].stem, "hardest questions with stems");
  check(an.ratingBands.reduce((s: number, b: any) => s + b.count, 0) === 2 && an.assignments.length === 2, "rating bands + per-assignment rows");
  check((await R1.get(`/classes/${cls.id}/analytics`)).status === 403, "analytics teacher-only");
  r = await RT.get(`/classes/${cls.id}/students`);
  const st1 = r.body.find((x: any) => x.user.id === s1.user.id);
  check(st1.completed === 2 && st1.avgScore === 75 && st1.accuracy !== null && st1.lastActive && st1.weakestTopic, `S1: 2 done, avg ${st1.avgScore}%, accuracy ${st1.accuracy}%, weakest ${st1.weakestTopic}`);
  r = await R2.get(`/classes/${cls.id}/leaderboard`);
  check(r.body.length === 2 && r.body[0].user.id === s1.user.id && r.body[0].points === 150 && r.body[1].isMe && r.body[1].points === 33, "leaderboard: S1 150 pts, S2 (me) 33");
  check((await RX.get(`/classes/${cls.id}/leaderboard`)).status === 404, "leaderboard members-only");
  r = await RT.get(`/assignments/${A1.id}/results`);
  check(r.body.length === 2 && r.body[0].best === 100 && r.body[0].attempts === 2 && r.body[1].best === 33, "results: S1 100 (2 attempts), S2 33");
  r = await RT.get(`/assignments/${A1.id}/attempts?user=${s2.user.username}`);
  check(r.body.length === 1 && r.body[0].revealed && r.body[0].items[0].correctAnswer, "teacher sees S2's attempt with answers");
  check((await R1.get(`/assignments/${A1.id}/attempts?user=${s2.user.id}`)).status === 403, "student can't read others' attempts");
  r = await RT.get(`/classes/${cls.id}/assignments`);
  check(r.body.find((a: any) => a.id === A1.id).avgScore === 67 && r.body.find((a: any) => a.id === A1.id).missing.length === 0, "assignment avg 67%, none missing");

  console.log("notebook quiz assignment");
  const [nb] = await db.insert(schema.notebooks).values({ ownerId: t.user.id, title: "Smoke NB", subjectId: "math", color: "#4b9bea" }).returning();
  const quizQs = ["m6", "m7", "m8"].map((id) => ({ ...bank.get(id), id: `nbq-${id}` }));
  const [quiz] = await db.insert(schema.notebookQuizzes).values({ notebookId: nb.id, title: "Notebook testi", source: "bank", questions: quizQs }).returning();
  r = await RT.post(`/classes/${cls.id}/assignments`, { title: "NB test", notebookQuizId: quiz.id, dueAt: due });
  check(r.status === 201 && r.body.source === "notebook" && r.body.questionCount === 3 && r.body.topic === "Notebook testi", "notebook quiz → assignment (snapshot of 3 questions)");
  const A3 = r.body;
  await db.update(schema.users).set({ role: "teacher" }).where(eq(schema.users.id, s1.user.id));
  const c2 = (await R1.post("/classes", { name: "S1 sinfi", subjectId: "math" })).body;
  check((await R1.post(`/classes/${c2.id}/assignments`, { title: "Begona", notebookQuizId: quiz.id, dueAt: due })).body.error === "quiz_not_found", "someone else's notebook quiz → 404");
  await R1.del(`/classes/${c2.id}`);
  r = await R1.post(`/assignments/${A3.id}/start`);
  check(r.body.question.id === "nbq-m6" && r.body.question.correctAnswer === undefined, "notebook questions served without answers");
  r = await R1.post(`/assignments/${A3.id}/answer`, { questionId: "nbq-m6", answer: right("m6") });
  check(!r.body.late, "answer a notebook question");

  console.log("due soon + due date (job)");
  await db
    .update(schema.assignments)
    .set({ createdAt: new Date(Date.now() - 3 * 24 * HOUR), dueAt: new Date(Date.now() + HOUR) })
    .where(eq(schema.assignments.id, A3.id));
  await sweepAssignments();
  await sweepAssignments();
  const soon = async (token: string) => (await rest(token).get("/notifications?limit=50")).body.items.filter((n: any) => n.text.includes("«NB test» topshirig‘i muddati yaqin"));
  check((await soon(s1.token)).length === 1 && (await soon(s2.token)).length === 1, "due soon → each unfinished student once (2 sweeps)");
  await db.update(schema.assignments).set({ dueAt: new Date(Date.now() - 60_000) }).where(eq(schema.assignments.id, A3.id));
  // An attempt's deadline is capped by the due date at start; move the open one with it.
  await db.update(schema.assignmentAttempts).set({ deadline: new Date(Date.now() - 60_000) }).where(eq(schema.assignmentAttempts.assignmentId, A3.id));
  await sweepAssignments();
  r = await RT.get("/notifications?limit=50");
  const closed = r.body.items.filter((n: any) => n.text.includes("«NB test» muddati tugadi"));
  check(closed.length === 1 && closed[0].text.includes("1/2") && closed[0].href.includes(cls.id), `teacher due-date summary: "${closed[0]?.text}"`);
  check((await R2.post(`/assignments/${A3.id}/start`)).body.error === "past_due", "start after due → 409 past_due");
  r = await R1.get(`/assignments/${A3.id}/attempts`);
  check(r.body.length === 1 && r.body[0].reason === "timeout" && r.body[0].correct === 1 && r.body[0].revealed, "open attempt closed at the due date, revealed");
  check((await R1.get(`/assignments/${A3.id}`)).body.closed === true, "assignment closed");

  console.log("in-class duel");
  const inv = nextNotification(S2, (n) => n.kind === "duel_invite");
  r = await R1.post(`/classes/${cls.id}/duel`, { opponent: s2.user.username, mode: "blitz" });
  check(r.status === 201 && r.body.code && r.body.status === "open" && r.body.isMine && r.body.subjectId === "math", "classmate challenge → /d/:code (open)");
  const n2 = await inv;
  check(n2.href === `/d/${r.body.code}`, "classmate gets duel_invite → /d/:code");
  check((await R1.post(`/classes/${cls.id}/duel`, { opponent: out.user.username, mode: "blitz" })).body.error === "user_not_found", "non-member opponent → 404");
  check((await RT.post(`/classes/${cls.id}/duel`, { opponent: s1.user.id, mode: "rapid" })).status === 201, "teacher can challenge a student");

  console.log("deletes");
  check((await R1.del(`/assignments/${A2.id}`)).status === 403, "student can't delete an assignment");
  check((await RT.del(`/assignments/${A2.id}`)).body.ok && (await R1.get(`/assignments/${A2.id}`)).status === 404, "teacher deletes an assignment");
  check((await R1.del(`/classes/${cls.id}`)).status === 403, "student can't delete the class");
  check((await RT.del(`/classes/${cls.id}`)).body.ok && (await R1.get(`/classes/${cls.id}`)).status === 404, "teacher deletes the class");

  console.log("ALL OK");
  for (const s of [S1, S2]) s.close();
  await pool.end();
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
