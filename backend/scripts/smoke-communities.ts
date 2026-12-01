// End-to-end smoke test for communities (PRD §5.6). Server must be running:
//   pnpm smoke:communities      (BASE_URL=http://localhost:4000 by default)
// 1. Create (slug, owner role), list / filter / mine, open join + leave.
// 2. Closed community: join request → live `notification.new` to the owner, members-only feed, accept / decline.
// 3. Feed: posts, announcements (admins only), @mentions, pagination, public read, reactions, comments, removal.
// 4. Duel post (a real `/d/:code` challenge), leaderboard by rating and weekly XP.
// 5. Roles + moderation: promote / demote, kick, ban / unban, owner can't leave.
// 6. Group vs group: challenge → rival admin notified → accept (announcements) / decline / duplicate.
// 7. Settings: closed → open admits pending requests; delete.
import { io, type Socket } from "socket.io-client";
import { inArray } from "drizzle-orm";
import { db, pool, schema } from "../src/db/index.js";
import { grantXp } from "../src/leagues/leagues.js";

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
  return {
    get: (p: string) => call("GET", p),
    post: (p: string, b: unknown = {}) => call("POST", p, b),
    patch: (p: string, b: unknown) => call("PATCH", p, b),
    del: (p: string) => call("DELETE", p),
  };
};

/** Waits for a live notification matching `pred`. */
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
  const [a, b, c] = await Promise.all([login("smoke_cm_a"), login("smoke_cm_b"), login("smoke_cm_c")]);
  const ids = [a.user.id, b.user.id, c.user.id];
  // Fresh state (re-runnable): their communities, memberships, notifications.
  await db.delete(schema.communities).where(inArray(schema.communities.ownerId, ids));
  await db.delete(schema.communityMembers).where(inArray(schema.communityMembers.userId, ids));
  await db.delete(schema.notifications).where(inArray(schema.notifications.userId, ids));

  const RA = rest(a.token);
  const RB = rest(b.token);
  const RC = rest(c.token);
  const anon = rest();
  const SA = io(BASE, { auth: { token: a.token }, transports: ["websocket"] });
  const SB = io(BASE, { auth: { token: b.token }, transports: ["websocket"] });
  const SC = io(BASE, { auth: { token: c.token }, transports: ["websocket"] });
  await Promise.all([SA, SB, SC].map((s) => new Promise((r) => s.once("connect", () => r(null)))));

  console.log("create / list / join");
  let r = await RA.post("/communities", { name: "Smoke Matematika", description: "Sinov guruhi", subjectId: "math", visibility: "open" });
  check(r.status === 201 && r.body.slug === "smoke-matematika" && r.body.myRole === "owner" && r.body.memberCount === 1, "create → 201, slug, owner, 1 member");
  const open = r.body.slug as string;
  r = await RA.post("/communities", { name: "Smoke Matematika", subjectId: "math" });
  check(r.status === 201 && r.body.slug === "smoke-matematika-2", "same name → suffixed slug");
  await RA.del(`/communities/${r.body.slug}`);
  check((await RA.post("/communities", { name: "x", subjectId: "math" })).status === 400, "short name → 400");
  check((await anon.post("/communities", { name: "Anon guruh", subjectId: "math" })).status === 401, "create without login → 401");
  r = await RA.get("/communities?scope=mine");
  check(r.body.some((x: any) => x.slug === open), "scope=mine lists it");
  r = await anon.get("/communities?q=smoke%20mat&subject=math");
  check(r.status === 200 && r.body.length === 1 && r.body[0].myStatus === "none", "public search by text + subject");
  check((await anon.get(`/communities?member=${a.user.username}`)).body.map((x: any) => x.slug).join() === open, "member=<username> lists a user's communities");
  check((await anon.get("/communities?subject=physics")).body.every((x: any) => x.subjectId === "physics"), "subject filter");
  check((await anon.get("/communities/dtm-matematika")).body.memberCount >= 10, "seeded community readable without login");
  r = await RB.post(`/communities/${open}/join`);
  check(r.body.myStatus === "member" && r.body.myRole === "member" && r.body.memberCount === 2, "B joins open → member");
  r = await RB.post(`/communities/${open}/leave`);
  check(r.body.myStatus === "none" && r.body.memberCount === 1, "B leaves");
  await RB.post(`/communities/${open}/join`);
  check((await RB.post(`/communities/${open}/join`)).body.memberCount === 2, "re-join is idempotent");

  console.log("closed community + join requests");
  r = await RA.post("/communities", { name: "Smoke Yopiq", subjectId: "uzlang", visibility: "closed" });
  const closed = r.body.slug as string;
  let live = nextNotification(SA, (n) => n.kind === "community" && n.href === `/c/${closed}?tab=members`);
  r = await RC.post(`/communities/${closed}/join`);
  check(r.body.myStatus === "pending" && r.body.memberCount === 1, "C joins closed → pending");
  check((await live).actor?.id === c.user.id, "owner gets live join-request notification");
  check((await RC.get(`/communities/${closed}/posts`)).body.error === "members_only", "pending user can't read the feed (403)");
  check((await anon.get(`/communities/${closed}/members`)).status === 403, "closed members list hidden from outsiders");
  check((await RA.get(`/communities/${closed}`)).body.pendingCount === 1, "owner sees pendingCount 1");
  check((await RB.get(`/communities/${closed}`)).body.pendingCount === 0, "outsider sees pendingCount 0");
  r = await RA.get(`/communities/${closed}/members?status=pending`);
  check(r.body.length === 1 && r.body[0].user.id === c.user.id, "owner lists pending requests");
  check((await RB.get(`/communities/${closed}/members?status=pending`)).status === 403, "non-admin can't list requests");
  check((await RB.post(`/communities/${closed}/members/${c.user.username}/accept`)).status === 403, "non-admin can't accept");
  live = nextNotification(SC, (n) => n.kind === "community" && n.text.includes("qabul"));
  r = await RA.post(`/communities/${closed}/members/${c.user.username}/accept`);
  check(r.body.ok, "owner accepts C");
  check((await live).href === `/c/${closed}`, "C gets accepted notification");
  check((await RC.get(`/communities/${closed}/posts`)).status === 200, "C reads the closed feed");
  await RB.post(`/communities/${closed}/join`);
  r = await RA.post(`/communities/${closed}/members/${b.user.id}/decline`);
  check(r.body.ok && (await RB.get(`/communities/${closed}`)).body.myStatus === "none", "owner declines B (by id) → none");
  check((await RA.post(`/communities/${closed}/members/${b.user.id}/decline`)).body.error === "no_request", "declining again → 404 no_request");

  console.log("feed");
  r = await RA.post(`/communities/${open}/posts`, { kind: "announcement", text: "Shanba kuni turnir!" });
  check(r.status === 201 && r.body.kind === "announcement" && r.body.canDelete, "owner posts an announcement");
  const ann = r.body.id;
  check((await RB.post(`/communities/${open}/posts`, { kind: "announcement", text: "x" })).body.error === "not_admin", "member can't post announcements");
  check((await RC.post(`/communities/${open}/posts`, { text: "x" })).body.error === "not_member", "non-member can't post");
  live = nextNotification(SA, (n) => n.kind === "community" && n.text.includes("eslatdi"));
  r = await RB.post(`/communities/${open}/posts`, { text: `Salom @${a.user.username}, savolim bor` });
  check(r.status === 201 && r.body.author.id === b.user.id && r.body.canDelete, "member posts");
  const bPost = r.body.id;
  check((await live).actor?.id === b.user.id, "mentioned owner gets a mention notification");
  for (let i = 0; i < 3; i++) await RB.post(`/communities/${open}/posts`, { text: `post ${i}` });
  r = await anon.get(`/communities/${open}/posts?limit=2`);
  check(r.status === 200 && r.body.items.length === 2 && r.body.hasMore && r.body.items[0].text === "post 2", "public feed page 1, newest first");
  const r2 = await anon.get(`/communities/${open}/posts?limit=10&before=${r.body.items[1].id}`);
  check(r2.body.items.length === 3 && !r2.body.hasMore && r2.body.items[2].id === ann, "page 2 by cursor ends with the first post");
  check(r.body.items.every((p: any) => !p.canDelete), "anonymous viewer can delete nothing");
  r = await RA.post(`/communities/${open}/posts/${bPost}/reactions`, { code: "fire" });
  check(r.body.reactions.fire === 1 && r.body.myReactions.includes("fire"), "react 🔥");
  r = await RB.post(`/communities/${open}/posts/${bPost}/reactions`, { code: "fire" });
  check(r.body.reactions.fire === 2, "second user → 2");
  r = await RA.post(`/communities/${open}/posts/${bPost}/reactions`, { code: "fire" });
  check(r.body.reactions.fire === 1 && !r.body.myReactions.includes("fire"), "toggle off");
  check((await RA.post(`/communities/${open}/posts/${bPost}/reactions`, { code: "poop" })).status === 400, "unknown reaction → 400");
  live = nextNotification(SB, (n) => n.kind === "community" && n.text.includes("izoh"));
  r = await RA.post(`/communities/${open}/posts/${bPost}/comments`, { text: "Yozing, yordam beraman" });
  check(r.status === 201 && r.body.author.id === a.user.id, "owner comments");
  check((await live).actor?.id === a.user.id, "post author gets a comment notification");
  r = await RB.post(`/communities/${open}/posts/${bPost}/comments`, { text: "Rahmat!" });
  const bComment = r.body.id;
  r = await RB.get(`/communities/${open}/posts/${bPost}/comments`);
  check(r.body.length === 2 && r.body[0].text === "Yozing, yordam beraman" && r.body[1].canDelete, "comments oldest first, mine deletable");
  check((await RB.get(`/communities/${open}/posts`)).body.items.find((p: any) => p.id === bPost).commentCount === 2, "post shows commentCount 2");
  check((await RA.del(`/communities/${open}/posts/${bPost}/comments/${bComment}`)).body.ok, "admin removes a member's comment");
  check((await RB.get(`/communities/${open}/posts/${bPost}/comments`)).body.length === 1, "removed comment hidden");
  check((await RB.del(`/communities/${open}/posts/${ann}`)).body.error === "forbidden", "member can't remove the owner's post");
  check((await RA.del(`/communities/${open}/posts/${bPost}`)).body.ok, "admin removes a member's post");
  check(!(await RB.get(`/communities/${open}/posts`)).body.items.some((p: any) => p.id === bPost), "removed post left the feed");
  check((await RB.post(`/communities/${open}/posts/${bPost}/comments`, { text: "?" })).body.error === "post_not_found", "can't comment on a removed post");

  console.log("duel post + leaderboard");
  r = await RB.post(`/communities/${open}/challenges`, { mode: "blitz", rated: false });
  check(r.status === 201 && r.body.kind === "duel" && /^[A-Z0-9]{6}$/.test(r.body.challenge.code) && r.body.challenge.subjectId === "math", "duel post carries a /d/:code challenge");
  const ch = await RA.get(`/challenges/${r.body.challenge.code}`);
  check(ch.body.status === "open" && ch.body.from.id === b.user.id && ch.body.isMine === false, "the code is a real open challenge");
  await grantXp(b.user.id, 30);
  r = await RA.get(`/communities/${open}/leaderboard?sort=weekly`);
  check(r.body.length === 2 && r.body[0].user.id === b.user.id && r.body[0].weeklyXp >= 30 && r.body[0].rank === 1, "weekly sort: B first with XP");
  r = await RA.get(`/communities/${open}/leaderboard?sort=rating`);
  check(r.body.every((x: any) => typeof x.rating === "number") && r.body.some((x: any) => x.isMe && x.role === "owner"), "rating sort with roles + isMe");
  check((await RC.get(`/communities/${closed}/leaderboard`)).body.length === 2, "closed board for members");

  console.log("roles + moderation");
  live = nextNotification(SB, (n) => n.kind === "community" && n.text.includes("admin"));
  check((await RA.post(`/communities/${open}/members/${b.user.username}/role`, { role: "admin" })).body.ok, "owner promotes B to admin");
  await live;
  check((await RB.get(`/communities/${open}`)).body.myRole === "admin", "B is admin");
  await RC.post(`/communities/${open}/join`);
  check((await RB.post(`/communities/${open}/members/${a.user.username}/kick`)).body.error === "forbidden", "admin can't kick the owner");
  check((await RB.post(`/communities/${open}/members/${c.user.username}/kick`)).body.ok, "admin kicks C");
  check((await RC.get(`/communities/${open}`)).body.myStatus === "none", "C is out");
  check((await RB.post(`/communities/${open}/members/${c.user.username}/ban`)).body.ok, "admin bans C");
  check((await RC.post(`/communities/${open}/join`)).body.error === "banned", "banned C can't re-join");
  check((await RC.get(`/communities/${open}/posts`)).body.error === "banned", "banned C can't read the feed");
  r = await RB.get(`/communities/${open}/members?status=banned`);
  check(r.body.length === 1 && r.body[0].user.id === c.user.id, "admin lists bans");
  check((await RB.del(`/communities/${open}/members/${c.user.username}/ban`)).body.ok, "unban");
  check((await RC.post(`/communities/${open}/join`)).body.myStatus === "member", "C can join again");
  check((await RB.post(`/communities/${open}/members/${c.user.username}/role`, { role: "admin" })).body.error === "not_owner", "only the owner changes roles");
  check((await RA.post(`/communities/${open}/members/${b.user.username}/role`, { role: "member" })).body.ok, "owner demotes B");
  check((await RB.post(`/communities/${open}/members/${c.user.username}/kick`)).body.error === "not_admin", "demoted B can't moderate");
  check((await RA.post(`/communities/${open}/leave`)).body.error === "owner_cannot_leave", "owner can't leave");
  r = await RA.get(`/communities/${open}/members`);
  check(r.body[0].role === "owner" && r.body.length === 3, "members: owner first");

  console.log("group vs group");
  r = await RB.post("/communities", { name: "Smoke B jamoasi", subjectId: "math" });
  const rival = r.body.slug as string;
  check((await RC.post(`/communities/${open}/battles`, { rival })).body.error === "not_admin", "member can't send a 5×5 challenge");
  live = nextNotification(SB, (n) => n.kind === "community" && n.text.includes("5×5"));
  r = await RA.post(`/communities/${open}/battles`, { rival });
  check(r.status === 201 && r.body.status === "pending" && !r.body.incoming && r.body.to.slug === rival, "owner challenges the rival");
  const battle = r.body.id;
  check((await live).href === `/c/${rival}?tab=tournaments`, "rival admin notified");
  check((await RA.post(`/communities/${open}/battles`, { rival })).body.error === "already_pending", "duplicate → 409");
  check((await RA.post(`/communities/${open}/battles/${battle}/accept`)).body.error === "forbidden", "challenger can't accept its own");
  r = await RB.get(`/communities/${rival}/battles`);
  check(r.body[0].incoming && r.body[0].from.slug === open, "rival sees it as incoming");
  live = nextNotification(SA, (n) => n.kind === "community" && n.text.includes("qabul"));
  r = await RB.post(`/communities/${rival}/battles/${battle}/accept`);
  check(r.body.status === "accepted", "rival accepts");
  await live;
  check((await RA.get(`/communities/${open}/posts?limit=1`)).body.items[0].text.includes("5×5"), "announcement in the challenger's feed");
  check((await RB.post(`/communities/${rival}/battles/${battle}/decline`)).body.error === "not_pending", "deciding twice → 409");
  r = await RA.post(`/communities/${open}/battles`, { rival });
  check((await RB.post(`/communities/${rival}/battles/${r.body.id}/decline`)).body.status === "declined", "second challenge declined");
  r = await RA.post(`/communities/${open}/battles`, { rival });
  check((await RA.post(`/communities/${open}/battles/${r.body.id}/cancel`)).body.status === "cancelled", "challenger cancels");

  console.log("settings + delete");
  await RB.post(`/communities/${closed}/join`);
  check((await RC.patch(`/communities/${closed}`, { visibility: "open" })).body.error === "not_admin", "member can't edit");
  r = await RA.patch(`/communities/${closed}`, { visibility: "open", description: "Endi ochiq" });
  check(r.body.visibility === "open" && r.body.memberCount === 3 && r.body.description === "Endi ochiq", "closed → open admits pending B");
  check((await RB.del(`/communities/${closed}`)).body.error === "not_owner", "non-owner can't delete");
  check((await RA.del(`/communities/${closed}`)).body.ok && (await RA.get(`/communities/${closed}`)).status === 404, "owner deletes → 404");
  const notes = (await RA.get("/notifications?limit=50")).body.items.filter((n: any) => n.kind === "community");
  check(notes.length >= 4, `owner has ${notes.length} community notifications in the list`);

  console.log("ALL OK");
  for (const s of [SA, SB, SC]) s.close();
  await pool.end();
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
