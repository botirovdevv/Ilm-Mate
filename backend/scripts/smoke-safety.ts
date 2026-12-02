// End-to-end checks for security hardening, child safety (PRD §5.4) and the content strategy (PRD §5.5).
// Server must be running (development, dev-login on): pnpm smoke:safety   (BASE_URL=http://localhost:4000)
// 1. Security: helmet headers, AI endpoints need a login, bad ids on comments, query limits clamp.
// 2. Personal data: public profile has no birth year / school / last seen; birth year locks once set.
// 3. Privacy: friend requests closed, private profile, hidden ratings, stranger DMs (adults only, never minors).
// 4. Reports: child-safety category → severity high (top of /mod/reports, urgent count); room chat messages reportable.
// 5. Open rooms: a minor's public room waits for a moderator, then is listed.
// 6. Community questions: submit → pending → duplicate refused → moderator approves with an edit → origin community.
const BASE = process.env.BASE_URL ?? "http://localhost:4000";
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
    return { status: r.status, headers: r.headers, body: (await r.json().catch(() => ({}))) as any };
  };
  return {
    get: (p: string) => call("GET", p),
    post: (p: string, b: unknown = {}) => call("POST", p, b),
    patch: (p: string, b: unknown) => call("PATCH", p, b),
    del: (p: string) => call("DELETE", p),
  };
};

async function user(name: string, birthYear?: number) {
  const a = await login(`sf${RUN}_${name}`);
  const api = rest(a.token);
  if (birthYear) check((await api.patch("/me", { birthYear })).status === 200, `${name} sets birth year ${birthYear}`);
  return { ...a, api, username: a.user.username, id: a.user.id };
}

async function main() {
  const anon = rest();
  console.log("1. security");
  const h = await anon.get("/health");
  check(h.headers.get("x-content-type-options") === "nosniff" && !!h.headers.get("content-security-policy"), "helmet headers on the API");
  check(!h.headers.get("x-powered-by"), "no X-Powered-By");
  check((await anon.post("/ai/quiz", { subjectId: "math", count: 3 })).status === 401, "AI quiz needs a login");
  check((await anon.post("/ai/explain", { questionId: "m1", picked: null })).status === 401, "AI explain needs a login");
  check((await anon.get("/duels/not-a-uuid/comments")).body.length === 0, "comments of a bad duel id → []");

  const adultA = await user("a", 1990);
  const adultC = await user("c", 1995);
  const minor = await user("m", new Date().getFullYear() - 15);
  const unknown = await user("u"); // no birth year = treated as a minor
  check((await adultA.api.post("/duels/not-a-uuid/comments", { questionId: "m1", text: "x" })).status === 404, "comment on a bad duel id → 404 (not 500)");
  check((await adultA.api.post("/duels/00000000-0000-0000-0000-000000000000/comments", { questionId: "m1", text: "x" })).status === 404, "comment on a question not in that duel → 404");
  check((await anon.get(`/users/${adultA.username}/duels?limit=abc`)).status === 200, "non-numeric limit is clamped, not NaN");
  check((await anon.get("/leaderboard?limit=-5")).status === 400, "negative leaderboard limit refused");

  console.log("2. personal data");
  const pub = await anon.get(`/users/${minor.username}`);
  check(pub.status === 200 && !("birthYear" in pub.body) && !("school" in pub.body) && !("lastSeen" in pub.body) && !("privacy" in pub.body), "public profile: no birth year / school / last seen / privacy");
  const meM = await minor.api.get("/me");
  check(meM.body.birthYear && meM.body.minor === true && meM.body.privacy?.dmStrangers === false, "own /me has birth year, minor flag, privacy");
  check((await minor.api.patch("/me", { birthYear: 1990 })).body.error === "birth_year_locked", "a minor can't change their birth year to become an adult");
  check((await minor.api.patch("/me", { school: "12-maktab", region: "Toshkent" })).status === 200, "profile edit saved on the server");
  check((await minor.api.get("/me")).body.school === "12-maktab", "school stored");
  check((await minor.api.patch("/me", { role: "admin" })).status === 400, "unknown fields (role) refused");

  console.log("3. privacy");
  check((await minor.api.patch("/me/privacy", { dmStrangers: true })).body.error === "minor_locked", "minor can't open stranger messages");
  check((await unknown.api.patch("/me/privacy", { dmStrangers: true })).body.error === "minor_locked", "unknown age counts as a minor");
  check((await adultC.api.patch("/me/privacy", { friendReq: "nobody" })).body.friendReq === "nobody", "C closes friend requests");
  check((await adultA.api.post(`/friends/${adultC.username}`)).body.error === "requests_closed", "A's request to C refused");
  await adultC.api.patch("/me/privacy", { friendReq: "everyone", dmStrangers: true });
  const dm = await adultA.api.post(`/messages/${adultC.username}`, { text: "Salom" });
  check(dm.status === 201, "adult → adult who allows strangers: message delivered");
  check((await minor.api.post(`/messages/${adultC.username}`, { text: "Salom" })).status === 403, "minor sender → stranger: refused");
  check((await adultA.api.post(`/messages/${minor.username}`, { text: "Salom" })).status === 403, "adult → minor stranger: refused");
  await adultC.api.post(`/friends/${adultA.username}/block`);
  check((await adultA.api.post(`/messages/${adultC.username}`, { text: "yana" })).status === 403, "blocked: no stranger message either");
  await adultC.api.del(`/friends/${adultA.username}`);
  await adultC.api.patch("/me/privacy", { challenge: "nobody" });
  await adultC.api.post(`/friends/${adultA.username}`);
  await adultA.api.post(`/friends/${adultC.username}/accept`);
  check((await adultA.api.post(`/messages/${adultC.username}`, { kind: "duel_invite" })).body.error === "challenges_closed", "duel invite refused when challenges are closed");
  await minor.api.patch("/me/privacy", { profile: "private" });
  const priv = await adultA.api.get(`/users/${minor.username}`);
  check(priv.body.private === true && priv.body.ratings.length === 0, "private profile → only the public card");
  check((await minor.api.get(`/users/${minor.username}`)).body.private !== true, "owner still sees their own profile");
  await adultC.api.patch("/me/privacy", { showRating: false });
  const hidden = await anon.get(`/users/${adultC.username}`);
  check(hidden.body.ratingsHidden === true && hidden.body.ratings.length === 0, "ratings hidden from others");

  console.log("4. reports");
  const admin = await user("adm"); // dev-login, then made admin directly below
  const { execFileSync } = await import("node:child_process");
  execFileSync("pnpm", ["-s", "make-admin", admin.username, "moderator"], { stdio: "ignore" });
  const rep = await minor.api.post("/reports", { targetType: "user", targetId: adultA.username, reason: "Menga haqorat yozdi", category: "harassment" });
  check(rep.status === 200 && rep.body.ok, "child-safety report filed");
  const queue = await admin.api.get("/mod/reports");
  check(queue.body[0]?.severity === "high", "high severity report is first in the queue");
  check((await admin.api.get("/mod/summary")).body.urgent >= 1, "summary counts urgent reports");
  const notes = await admin.api.get("/notifications");
  check(notes.body.items.some((n: any) => n.kind === "moderation" && n.text.includes("Shoshilinch")), "moderators notified of the urgent report");

  console.log("5. open rooms");
  const room = await minor.api.post("/rooms", { name: `Smoke xona ${RUN}`, type: "focus", subjectId: "math", visibility: "public" });
  check(room.status === 201 && room.body.approval === "pending", "minor's public room waits for approval");
  check(!(await adultA.api.get("/rooms")).body.some((r: any) => r.code === room.body.code), "pending room not listed for others");
  check((await admin.api.get("/mod/rooms")).body.some((r: any) => r.code === room.body.code), "pending room in /mod/rooms");
  check((await admin.api.post(`/mod/rooms/${room.body.code}`, { action: "approve" })).body.ok, "moderator approves");
  check((await adultA.api.get("/rooms")).body.some((r: any) => r.code === room.body.code), "approved room listed");
  const adultRoom = await adultA.api.post("/rooms", { name: `Kattalar ${RUN}`, type: "focus", subjectId: "math", visibility: "public" });
  check(adultRoom.body.approval === "approved", "adult's public room listed at once");
  await adultA.api.post(`/rooms/${room.body.code}/join`);
  const msg = await adultA.api.post(`/rooms/${room.body.code}/messages`, { text: "yomon so‘z" });
  const rr = await minor.api.post("/reports", { targetType: "room_message", targetId: msg.body.id, reason: "Odobsiz xabar" });
  check(rr.body.ok, "room chat message reported");
  check((await adultC.api.post("/reports", { targetType: "room_message", targetId: msg.body.id, reason: "spam" })).status === 404, "non-member can't report a room message");
  const act = await admin.api.post("/mod/reports/action", { targetType: "room_message", targetId: msg.body.id, action: "remove" });
  check(act.status === 200, "moderator removes the room message");
  const after = await minor.api.get(`/rooms/${room.body.code}/messages`);
  check(after.body.messages.some((m: any) => m.id === msg.body.id && m.text.includes("o‘chirildi")), "removed text replaced");

  console.log("6. community questions");
  const body = {
    subjectId: "math",
    topic: "Smoke",
    stem: `Smoke savoli ${RUN}: $2 + 3$ nechaga teng?`,
    options: ["$5$", "$6$", "$4$", "$23$"],
    correct: 0,
    explanation: "Oddiy qo‘shish: $2 + 3 = 5$.",
    difficulty: "easy",
    license: "CC BY 4.0",
  };
  const sub = await minor.api.post("/questions", body);
  check(sub.status === 201 && sub.body.status === "pending" && sub.body.origin === "community" && sub.body.license.includes(minor.username), "submitted: pending, community, CC BY with author");
  check((await adultA.api.post("/questions", { ...body, stem: body.stem.toUpperCase() })).body.error === "duplicate_question", "same question again → duplicate");
  check((await minor.api.post("/questions", { ...body, stem: "Boshqa savol matni bu yerda", options: ["1", "1", "2", "3"] })).body.error === "duplicate_options", "duplicate options refused");
  check((await minor.api.post("/questions", { ...body, sourceUrl: "javascript:alert(1)" })).status === 400, "non-http source URL refused");
  check((await minor.api.get("/questions/mine")).body[0]?.id === sub.body.id, "my questions list");
  const pending = await admin.api.get("/mod/questions");
  const pq = pending.body.find((x: any) => x.id === sub.body.id);
  check(pq && pq.origin === "community" && pq.license && pq.explanation, "moderator sees origin, licence, explanation");
  check((await adultA.api.post(`/mod/questions/${sub.body.id}`, { action: "approve" })).status === 403, "students can't moderate");
  check((await admin.api.post(`/mod/questions/${sub.body.id}`, { action: "approve", edit: { topic: "Arifmetika" } })).body.ok, "moderator approves with an edit");
  const mine = await minor.api.get("/questions/mine");
  check(mine.body[0].status === "approved" && mine.body[0].topic === "Arifmetika", "approved + edit applied");
  check((await minor.api.get("/notifications")).body.items.some((n: any) => n.text.includes("tasdiqlandi")), "author notified");
  check((await minor.api.del(`/questions/${sub.body.id}`)).status === 404, "approved questions can't be withdrawn");
  const stats = await anon.get("/questions/stats");
  check(stats.body.some((r: any) => r.origin === "community"), "bank stats by origin");

  console.log("\nALL SAFETY CHECKS PASSED");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
