// End-to-end smoke test for the moderation queue, platform roles, bans and class tournaments (server must be running;
// `pnpm db:seed` makes aziz_dtm an admin). Fresh users per run (`mo<run>_…`).
//   pnpm smoke:moderation      (BASE_URL=http://localhost:<port>)
// 1. Roles: students get 403 on /mod and /admin; `pnpm make-admin` CLI; admin sets a moderator; moderator ≠ admin.
// 2. Reports: question (dedupe, 3 reports pull it from duels, dismiss resets, remove archives), user from a chat
//    (message snapshot), message (remove), community post (warn + remove), comment (dismiss), room (remove = close);
//    validation (own, unknown). Queue grouping, summary counts, audit log.
// 3. Bans: temp ban from a report → REST 403 banned, live socket dropped, handshake refused, login refused; unban;
//    permanent ban; hierarchy (no banning admins / other moderators / yourself); expiry logic of the cache.
// 4. Anti-cheat flags: flagged duel in the queue with risk, warn, already reviewed, unknown.
// 5. Pending questions: approve / reject.
// 6. Admin: stats, user search, role change rules.
// 7. Class tournament: only the class teacher creates it, students notified, outsiders can't see / join.
import { execFileSync } from "node:child_process";
import { io, type Socket } from "socket.io-client";
import { eq } from "drizzle-orm";
import { db, pool, schema } from "../src/db/index.js";
import { activeBan, setBan } from "../src/moderation/bans.js";

const BASE = process.env.BASE_URL ?? "http://localhost:4000";
const RUN = Date.now().toString(36).slice(-5);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let checks = 0;

function check(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  checks++;
  console.log(`  ok  ${msg}`);
}

async function login(username: string) {
  const r = await fetch(`${BASE}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username }) });
  return { status: r.status, body: (await r.json()) as any };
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
  return { get: (p: string) => call("GET", p), post: (p: string, b: unknown = {}) => call("POST", p, b), del: (p: string) => call("DELETE", p), patch: (p: string, b: unknown) => call("PATCH", p, b) };
};

async function user(name: string) {
  const r = await login(`mo${RUN}_${name}`);
  if (r.status !== 200) throw new Error(`login ${name}: ${r.status}`);
  return { id: r.body.user.id as string, username: r.body.user.username as string, token: r.body.token as string, api: rest(r.body.token) };
}

function connect(token: string) {
  return new Promise<Socket>((res, rej) => {
    const s = io(BASE, { auth: { token }, transports: ["websocket"], reconnection: false });
    s.on("connect", () => res(s));
    s.on("connect_error", (e) => rej(e));
  });
}

async function waitFor(what: string, fn: () => Promise<boolean> | boolean, ms = 5000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await sleep(100);
  }
  throw new Error(`timeout: ${what}`);
}

const item = async (api: ReturnType<typeof rest>, type: string, id: string, status = "open") =>
  ((await api.get(`/mod/reports?status=${status}&limit=300`)).body as any[]).find((i) => i.targetType === type && i.targetId === id);

async function main() {
  console.log(`moderation smoke (run ${RUN}) against ${BASE}`);
  const adminLogin = await login("aziz_dtm");
  check(adminLogin.status === 200, "admin (aziz_dtm) logs in");
  const admin = { id: adminLogin.body.user.id as string, api: rest(adminLogin.body.token) };
  const [a, b, c, m, m2] = await Promise.all([user("a"), user("b"), user("c"), user("mod"), user("mod2")]);

  // ---------------------------------------------------------------- 1. roles
  console.log("1. roles");
  check((await a.api.get("/mod/summary")).status === 403, "student: /mod/summary → 403");
  check((await a.api.get("/admin/stats")).status === 403, "student: /admin/stats → 403");
  check((await rest().get("/mod/summary")).status === 401, "no token: /mod/summary → 401");
  const cli = (args: string[]) => {
    try {
      return { code: 0, out: execFileSync("pnpm", ["-s", "make-admin", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }) };
    } catch (e: any) {
      return { code: e.status as number, out: String(e.stderr ?? "") };
    }
  };
  check(cli([]).code === 2, "make-admin without a username → usage, exit 2");
  check(cli([`mo${RUN}_nobody`]).code === 1, "make-admin unknown user → exit 1");
  const made = cli([m.username, "moderator"]);
  check(made.code === 0 && made.out.includes("→ moderator"), `make-admin ${m.username} moderator → ${made.out.trim()}`);
  check((await m.api.get("/mod/summary")).status === 200, "moderator: /mod/summary → 200");
  check((await m.api.get("/admin/stats")).status === 403, "moderator: /admin/* → 403");
  const setMod = await admin.api.post(`/admin/users/${m2.id}/role`, { role: "moderator" });
  check(setMod.status === 200 && setMod.body.role === "moderator", "admin sets a second moderator via /admin/users/:id/role");
  check((await m.api.post(`/admin/users/${a.id}/role`, { role: "admin" })).status === 403, "moderator can't change roles");
  check((await admin.api.post(`/admin/users/${admin.id}/role`, { role: "student" })).status === 400, "admin can't change their own role");
  check((await admin.api.post(`/admin/users/${a.id}/role`, { role: "bot" })).status === 400, "role 'bot' rejected");

  // ---------------------------------------------------------------- 2. reports
  console.log("2. reports");
  const qid = `mod-${RUN}`;
  await db.insert(schema.questions).values({ id: qid, subjectId: "math", topic: "Test", stem: `Moderation test ${RUN}`, options: ["1", "2", "3", "4"].map((text, i) => ({ id: "abcd"[i], text })), correctAnswer: ["a"] });
  const before = (await m.api.get("/mod/summary")).body;
  for (const u of [a, b]) check((await u.api.post("/reports", { targetType: "question", targetId: qid, reason: "Javob noto‘g‘ri" })).body.duplicate === false, `${u.username.slice(-1)} reports the question`);
  const dup = await a.api.post("/reports", { targetType: "question", targetId: qid, reason: "Imlo xatosi" });
  check(dup.status === 200 && dup.body.duplicate === true, "a second open report by the same user is a no-op (duplicate)");
  await c.api.post("/reports", { targetType: "question", targetId: qid, reason: "Savol tushunarsiz" });
  const q1 = await db.query.questions.findFirst({ where: eq(schema.questions.id, qid) });
  check(q1?.reportCount === 3, "3 distinct reporters → reportCount 3 (pulled from duel picks: reportCount < 3)");
  let it = await item(m.api, "question", qid);
  check(it && it.count === 3 && it.reporters.length === 3 && it.question?.stem.includes(RUN), "queue groups the 3 reports into one item with the question");
  check(it.reasons[0].reason === "Javob noto‘g‘ri" && it.reasons[0].count === 2, "reasons aggregated with counts");
  check((await m.api.get("/mod/summary")).body.reports === before.reports + 1, "summary counts targets, not reports");
  check((await a.api.post("/reports", { targetType: "question", targetId: "nope-" + RUN, reason: "x y" })).status === 404, "unknown question → 404");
  check((await a.api.post("/reports", { targetType: "question", targetId: qid, reason: "x" })).status === 400, "reason too short → 400");
  let r = await m.api.post("/mod/reports/action", { targetType: "question", targetId: qid, action: "dismiss" });
  check(r.status === 200 && r.body.closed === 3 && r.body.status === "rejected", "dismiss closes all 3 as rejected");
  check((await db.query.questions.findFirst({ where: eq(schema.questions.id, qid) }))?.reportCount === 0, "dismiss resets reportCount → back in duels");
  check(!(await item(m.api, "question", qid)), "dismissed item leaves the open queue");
  it = await item(m.api, "question", qid, "all");
  check(it?.status === "rejected" && it.action === "dismiss" && it.resolvedBy?.id === m.id, "`all` shows it closed: action + moderator");
  check((await m.api.post("/mod/reports/action", { targetType: "question", targetId: qid, action: "dismiss" })).status === 409, "acting again → 409 no_open_reports");
  await b.api.post("/reports", { targetType: "question", targetId: qid, reason: "Javob noto‘g‘ri" });
  r = await m.api.post("/mod/reports/action", { targetType: "question", targetId: qid, action: "remove" });
  check(r.status === 200 && (await db.query.questions.findFirst({ where: eq(schema.questions.id, qid) }))?.status === "archived", "remove archives the question");
  check((await m.api.post("/mod/reports/action", { targetType: "question", targetId: qid, action: "warn" })).status === 409, "nothing open → 409");

  // chat: a and b become friends, a sends messages, b reports a from the chat
  await a.api.post(`/friends/${b.id}`);
  await b.api.post(`/friends/${a.id}/accept`);
  const msgs: any[] = [];
  for (const t of ["salom", "yomon so‘z 1", "yomon so‘z 2"]) msgs.push((await a.api.post(`/messages/${b.id}`, { kind: "text", text: t })).body);
  check(msgs.every((x) => x.id), "a sends 3 chat messages to b");
  r = await b.api.post("/reports", { targetType: "user", targetId: a.username, reason: "Haqorat yoki so‘kinish", context: "chat" });
  check(r.status === 200, "b reports a by username from the chat");
  it = await item(m.api, "user", a.id);
  check(it?.user?.id === a.id && it.lines?.length === 3 && it.lines[2].text === "yomon so‘z 2", "user report: target resolved to the id, last chat lines snapshotted");
  check(it.href === `/profile/${a.username}`, "href → profile");
  check((await a.api.post("/reports", { targetType: "user", targetId: a.id, reason: "test" })).status === 400, "reporting yourself → 400 own");
  check((await a.api.post("/reports", { targetType: "user", targetId: "bot_madina", reason: "test" })).status === 404, "bots can't be reported → 404");

  r = await b.api.post("/reports", { targetType: "message", targetId: msgs[1].id, reason: "Haqorat" });
  check(r.status === 200, "b reports one of a's messages");
  check((await c.api.post("/reports", { targetType: "message", targetId: msgs[1].id, reason: "Haqorat" })).status === 404, "someone outside the conversation can't report it → 404");
  it = await item(m.api, "message", msgs[1].id);
  check(it?.text === "yomon so‘z 1" && it.user?.id === a.id && it.removed === false, "message item: text snapshot + author");
  r = await m.api.post("/mod/reports/action", { targetType: "message", targetId: msgs[1].id, action: "remove" });
  const thread = (await b.api.get(`/messages/${a.id}`)).body.messages as any[];
  check(r.status === 200 && thread.find((x) => x.id === msgs[1].id)?.text.includes("moderator"), "remove replaces the message text for both sides");
  check((await item(m.api, "message", msgs[1].id, "all"))?.removed === true, "closed item shows removed");

  // community post + comment
  const comm = (await a.api.post("/communities", { name: `Mod test ${RUN}`, subjectId: "math" })).body;
  await b.api.post(`/communities/${comm.slug}/join`);
  const post = (await a.api.post(`/communities/${comm.slug}/posts`, { text: `Spam post ${RUN}` })).body;
  const comment = (await a.api.post(`/communities/${comm.slug}/posts/${post.id}/comments`, { text: "spam comment" })).body;
  check(post.id && comment.id, "a posts + comments in a community");
  check((await b.api.post("/reports", { targetType: "post", targetId: post.id, reason: "Spam" })).status === 200, "b reports the post");
  check((await b.api.post("/reports", { targetType: "comment", targetId: comment.id, reason: "Spam" })).status === 200, "b reports the comment");
  check((await a.api.post("/reports", { targetType: "post", targetId: post.id, reason: "Spam" })).status === 400, "own post → 400");
  it = await item(m.api, "post", post.id);
  check(it?.href === `/c/${comm.slug}` && it.text.includes(RUN), "post item links to the community");
  r = await m.api.post("/mod/reports/action", { targetType: "post", targetId: post.id, action: "warn", note: "Spam tarqatish", removeContent: true });
  check(r.status === 200, "warn the author + remove the post");
  const feed = (await b.api.get(`/communities/${comm.slug}/posts`)).body.items as any[];
  check(!feed.some((p) => p.id === post.id), "post gone from the feed");
  const aNotes = (await a.api.get("/notifications")).body.items as any[];
  check(aNotes.some((n) => n.kind === "moderation" && n.text.includes("Spam tarqatish")), "author gets a `moderation` notification with the reason");
  let detail = (await m.api.get(`/mod/users/${a.id}`)).body;
  check(detail.user.warnings === 1 && detail.sanctions[0].kind === "warn" && detail.sanctions[0].by.id === m.id, "user detail: 1 warning by the moderator");
  check((await m.api.post("/mod/reports/action", { targetType: "comment", targetId: comment.id, action: "dismiss" })).body.status === "rejected", "comment report dismissed");

  // room
  const room = (await a.api.post("/rooms", { name: `Spam room ${RUN}`, type: "free", subjectId: "math" })).body;
  check(!!room.code, "a opens a study room");
  check((await b.api.post("/reports", { targetType: "room", targetId: room.code.toLowerCase(), reason: "Spam xabarlar" })).status === 200, "b reports the room by code (any case)");
  it = await item(m.api, "room", room.code);
  check(it?.user?.id === a.id && it.text === `Spam room ${RUN}` && it.href === `/rooms/${room.code}`, "room item: host + name + link");
  await m.api.post("/mod/reports/action", { targetType: "room", targetId: room.code, action: "remove" });
  check((await a.api.get(`/rooms/${room.code}`)).body.status === "closed", "remove closes the room");
  check((await m.api.post("/mod/reports/action", { targetType: "user", targetId: a.id, action: "remove" })).status === 400, "users can't be 'removed' → 400 not_removable");

  // ---------------------------------------------------------------- 3. bans
  console.log("3. bans");
  const sock = await connect(a.token);
  let dropped = false;
  sock.on("disconnect", () => (dropped = true));
  r = await m.api.post("/mod/reports/action", { targetType: "user", targetId: a.id, action: "ban", days: 1, note: "Haqorat" });
  check(r.status === 200 && r.body.closed === 1, "ban a for 1 day from the user report");
  let me = await a.api.get("/me");
  check(me.status === 403 && me.body.error === "banned" && me.body.reason === "Haqorat" && me.body.until > Date.now() + 23 * 3600_000, "banned: REST → 403 banned with until + reason");
  check((await a.api.get("/tournaments")).status === 403, "banned: optional-auth routes refuse the token too");
  await waitFor("socket dropped", () => dropped, 3000);
  check(dropped, "banned: the live socket is disconnected at once");
  const refused = await connect(a.token).then((s) => (s.close(), "connected")).catch((e) => String(e.message));
  check(refused === "banned", "banned: socket handshake refused (banned)");
  const relog = await login(a.username);
  check(relog.status === 403 && relog.body.error === "banned", "banned: login refused");
  check((await rest().get(`/users/${a.username}`)).status === 200, "public profile still readable");
  detail = (await m.api.get(`/mod/users/${a.id}`)).body;
  check(detail.user.ban?.until > Date.now() && detail.sanctions.some((s: any) => s.kind === "ban" && s.active), "user detail shows the active ban");
  check((await admin.api.get(`/admin/users?q=mo${RUN}_a`)).body.find((u: any) => u.id === a.id)?.ban !== null, "admin user list shows the ban");
  r = await m.api.del(`/mod/users/${a.id}/ban`);
  check(r.status === 200 && r.body.user.ban === null, "unban");
  check((await a.api.get("/me")).status === 200, "after unban: REST works again");
  (await connect(a.token)).close();
  check(true, "after unban: socket connects");
  check((await m.api.del(`/mod/users/${a.id}/ban`)).status === 409, "unban when not banned → 409");
  r = await m.api.post(`/mod/users/${c.id}/ban`, { reason: "Cheat" });
  check(r.status === 200 && r.body.user.ban && r.body.user.ban.until === null, "permanent ban (no days)");
  check((await c.api.get("/me")).body.until === null, "permanent: until null in the 403");
  check((await m.api.post(`/mod/users/${c.id}/ban`, { days: 3, reason: "Cheat 2" })).body.sanctions.filter((s: any) => s.active).length === 1, "a new ban replaces the old one (one active)");
  await m.api.del(`/mod/users/${c.id}/ban`);
  check((await m.api.post(`/mod/users/${admin.id}/ban`, { reason: "x y" })).status === 403, "moderator can't ban an admin");
  check((await m.api.post(`/mod/users/${m2.id}/ban`, { reason: "x y" })).status === 403, "moderator can't ban another moderator");
  check((await m.api.post(`/mod/users/${m.id}/warn`, { reason: "x y" })).status === 400, "can't warn yourself");
  check((await admin.api.post(`/mod/users/${m2.id}/warn`, { reason: "Ehtiyot bo‘ling" })).status === 200, "admin can warn a moderator");
  setBan("cache-test", { until: Date.now() - 1, reason: "old" });
  check(activeBan("cache-test") === null, "ban cache: an expired temporary ban no longer counts");
  setBan("cache-test", { until: null, reason: "perm" });
  check(activeBan("cache-test")?.until === null, "ban cache: permanent ban stays");

  // ---------------------------------------------------------------- 4. anti-cheat flags
  console.log("4. anti-cheat flags");
  const [duel] = await db.insert(schema.duels).values({ mode: "blitz", subjectId: "math", rated: true, status: "finished", endedAt: new Date() }).returning();
  await db.insert(schema.duelPlayers).values([
    { duelId: duel.id, userId: b.id, seat: 0, ratingBefore: 1400, score: 7, outcome: "win", tabSwitches: 4, suspicious: true, suspicionReasons: ["fast_correct", "tab_switches"] },
    { duelId: duel.id, userId: c.id, seat: 1, ratingBefore: 1400, score: 2, outcome: "loss" },
  ]);
  await db.insert(schema.duelAnswers).values([
    { duelId: duel.id, userId: b.id, questionId: "m1", answer: ["a"], isCorrect: true, timeMs: 900 },
    { duelId: duel.id, userId: b.id, questionId: "m2", answer: ["b"], isCorrect: true, timeMs: 1100 },
    { duelId: duel.id, userId: b.id, questionId: "m3", answer: null, isCorrect: false, timeMs: 60000 },
  ]);
  const flags = (await m.api.get("/mod/duels")).body as any[];
  const f = flags.find((x) => x.duelId === duel.id);
  check(f && f.user.id === b.id && f.opponent.id === c.id, "flagged duel listed with player + opponent");
  check(f.reasons.length === 2 && f.risk >= 65 && f.risk <= 99 && f.tabSwitches === 4, `risk ${f.risk}% from reasons + tab switches`);
  check(f.answered === 2 && f.correct === 2 && f.avgCorrectMs === 1000, "answer stats: 2 answered, 2 correct, avg 1.0 s");
  check(!flags.some((x) => x.duelId === duel.id && x.user.id === c.id), "the clean opponent isn't listed");
  check((await m.api.post(`/mod/duels/${duel.id}/${c.id}`, { action: "dismiss" })).status === 404, "acting on an unflagged player → 404");
  check((await m.api.post(`/mod/duels/${duel.id}/${b.id}`, { action: "warn" })).status === 200, "warn the flagged player");
  check(!((await m.api.get("/mod/duels")).body as any[]).some((x) => x.duelId === duel.id), "reviewed flag leaves the queue");
  check((await m.api.post(`/mod/duels/${duel.id}/${b.id}`, { action: "ban" })).status === 409, "second review → 409 already_reviewed");
  check(((await b.api.get("/notifications")).body.items as any[]).some((n) => n.kind === "moderation"), "flagged player notified of the warning");

  // ---------------------------------------------------------------- 5. pending questions
  console.log("5. pending questions");
  for (const s of ["1", "2"]) {
    // History subject + 4 options so an approved test question can't break other suites' duel picks (archived at the end).
    await db.insert(schema.questions).values({ id: `modp-${RUN}-${s}`, subjectId: "history", topic: "Test", stem: `Pending ${s}`, options: ["1", "2", "3", "4"].map((text, i) => ({ id: "abcd"[i], text })), correctAnswer: ["a"], status: "pending", authorId: a.id });
  }
  const pend = (await m.api.get("/mod/questions")).body as any[];
  check(pend.some((p) => p.id === `modp-${RUN}-1` && p.author?.id === a.id), "pending question listed with its author");
  check((await m.api.post(`/mod/questions/modp-${RUN}-1`, { action: "approve" })).status === 200, "approve");
  check((await m.api.post(`/mod/questions/modp-${RUN}-2`, { action: "reject" })).status === 200, "reject");
  const statuses = await Promise.all([1, 2].map((s) => db.query.questions.findFirst({ where: eq(schema.questions.id, `modp-${RUN}-${s}`) })));
  check(statuses[0]?.status === "approved" && statuses[1]?.status === "rejected", "statuses stored");
  check((await m.api.post(`/mod/questions/modp-${RUN}-1`, { action: "reject" })).status === 404, "not pending any more → 404");
  await db.update(schema.questions).set({ status: "archived" }).where(eq(schema.questions.id, `modp-${RUN}-1`)); // keep the bank clean

  // ---------------------------------------------------------------- audit log
  const log = (await m.api.get(`/mod/log?user=${a.id}`)).body as any[];
  const actions = log.map((l) => l.action);
  check(["report.warn", "user.warn", "report.ban", "user.ban", "user.unban", "report.remove"].every((x) => actions.includes(x)), `audit log for a: ${[...new Set(actions)].join(", ")}`);
  check(log.find((l) => l.action === "user.ban")?.actor?.id === m.id, "audit entries name the moderator");
  const all = (await m.api.get("/mod/log?limit=500")).body as any[];
  check(all.some((l) => l.action === "role.set" && l.user?.id === m.id && l.details.via === "cli"), "CLI role change is in the audit log");
  check(all.some((l) => l.action === "duel.warn" && l.targetId === duel.id), "duel review in the audit log");

  // ---------------------------------------------------------------- 6. admin
  console.log("6. admin");
  const stats = (await admin.api.get("/admin/stats")).body;
  check(stats.users > 5 && typeof stats.duelsToday === "number" && stats.openReports >= 0 && typeof stats.banned === "number", `stats: ${JSON.stringify(stats)}`);
  const found = (await admin.api.get(`/admin/users?q=mo${RUN}`)).body as any[];
  check(found.length === 5 && found[0].role === "moderator", "user search by username, staff first");
  check(found.find((u) => u.id === b.id)?.warnings === 1, "warnings count in the user list");

  // ---------------------------------------------------------------- 7. class tournament
  console.log("7. class tournament");
  const t = await user("teach");
  await t.api.patch("/me", { birthYear: 1990 });
  await t.api.post("/teacher/enable");
  const cls = (await t.api.post("/classes", { name: `Sinf ${RUN}`, subjectId: "math" })).body;
  check((await b.api.post("/classes/join", { code: cls.code })).status === 200, "b joins the teacher's class");
  const payload = { name: `Sinf turniri ${RUN}`, format: "arena", subjectId: "math", mode: "blitz", startsAt: Date.now() + 30 * 60_000, durationMin: 30, classId: cls.id };
  check((await c.api.post("/tournaments", payload)).status === 403, "not the class teacher → 403 not_class_teacher");
  check((await t.api.post("/tournaments", { ...payload, communitySlug: comm.slug })).status === 400, "class + community at once → 400");
  const ct = await t.api.post("/tournaments", payload);
  check(ct.status === 201 && ct.body.class?.id === cls.id && ct.body.organizer === cls.name, "teacher creates a class tournament (class + organizer)");
  await waitFor("student notified", async () => ((await b.api.get("/notifications")).body.items as any[]).some((n) => n.kind === "tournament" && n.href === `/t/${ct.body.id}`));
  check(true, "class students get a tournament notification");
  check(((await b.api.get(`/tournaments?class=${cls.id}`)).body as any[]).some((x) => x.id === ct.body.id), "student sees it (list ?class=)");
  check(!((await c.api.get("/tournaments?status=upcoming&limit=100")).body as any[]).some((x) => x.id === ct.body.id), "outsiders don't see it in the list");
  check((await c.api.get(`/tournaments/${ct.body.id}`)).body.joinBlock === "members_only", "outsider: joinBlock members_only");
  check((await c.api.post(`/tournaments/${ct.body.id}/join`)).status === 403, "outsider join → 403 members_only");
  check((await b.api.post(`/tournaments/${ct.body.id}/join`)).body.registered === true, "student joins");
  check((await t.api.post(`/tournaments/${ct.body.id}/join`)).status === 200, "the teacher can play too");
  check((await t.api.del(`/tournaments/${ct.body.id}`)).status === 200, "teacher cancels it");

  console.log(`\nmoderation smoke passed (${checks} checks)`);
}

main()
  .then(() => pool.end().then(() => process.exit(0)))
  .catch(async (e) => {
    console.error(e);
    await pool.end();
    process.exit(1);
  });
