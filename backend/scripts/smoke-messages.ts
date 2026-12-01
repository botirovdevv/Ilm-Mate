// End-to-end smoke test for the social layer: friends, direct messages, notifications. Server must be running:
//   pnpm smoke:messages      (BASE_URL=http://localhost:4000 by default)
// 1. Friend request → `notification.new` (friend_request) → accept → friend_accepted; DMs need friendship (403 before).
// 2. A sends texts → B receives `message.new` live; unread counters; conversation list; paginated history.
// 3. B reads → A gets `message.read`; unread back to 0.
// 4. A invites B to a duel → message carries a real `/d/:code` challenge + duel_invite notification; B accepts the
//    link → duel → both get a duel_result notification. B goes offline, A asks for a rematch → B gets rematch_missed.
// 5. Notifications: pagination, mark one read, mark all read.
// 6. Block: blocked user can't message or re-request; unblock.
import { io, type Socket } from "socket.io-client";
import { inArray, or } from "drizzle-orm";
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

const rest = (token: string) => {
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(`${BASE}/api${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: r.status, body: (await r.json().catch(() => ({}))) as any };
  };
  return {
    get: (p: string) => call("GET", p),
    post: (p: string, b: unknown = {}) => call("POST", p, b),
    del: (p: string) => call("DELETE", p),
  };
};

/** Socket client that records events, can await them, and auto-answers duel questions. */
class Client {
  s: Socket;
  seen: { event: string; payload: any }[] = [];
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
      await sleep(100 + Math.random() * 200);
      this.s.emit("answer.submit", { questionId: p.question.id, answer: [p.question.options[0].id], confident: false });
    });
  }
  connected() {
    return new Promise<void>((resolve, reject) => {
      if (this.s.connected) return resolve();
      this.s.once("connect", () => resolve());
      this.s.once("connect_error", reject);
    });
  }
  next<T = any>(event: string, pred: (p: any) => boolean = () => true, ms = 30_000): Promise<T> {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`${this.name}: timeout waiting for ${event}`)), ms);
      this.waiters.push({ event, pred, resolve: (p) => (clearTimeout(t), resolve(p)) });
    });
  }
  count(event: string, pred: (p: any) => boolean = () => true) {
    return this.seen.filter((e) => e.event === event && pred(e.payload)).length;
  }
}

async function main() {
  const [a, b] = await Promise.all([login("smoke_dm_a"), login("smoke_dm_b")]);
  const ids = [a.user.id, b.user.id];
  // Fresh state between the two test users (the script is re-runnable).
  await db.delete(schema.friendships).where(or(inArray(schema.friendships.requesterId, ids), inArray(schema.friendships.addresseeId, ids)));
  await db.delete(schema.conversations).where(or(inArray(schema.conversations.userA, ids), inArray(schema.conversations.userB, ids)));
  await db.delete(schema.notifications).where(inArray(schema.notifications.userId, ids));

  const RA = rest(a.token);
  const RB = rest(b.token);
  const A = new Client("A", a.token);
  const B = new Client("B", b.token);
  await Promise.all([A.connected(), B.connected()]);

  console.log("friends");
  let r = await RA.post(`/messages/${b.user.username}`, { text: "salom" });
  check(r.status === 403 && r.body.error === "not_friends", "DM before friendship → 403 not_friends");
  let notif = B.next("notification.new", (n) => n.kind === "friend_request");
  r = await RA.post(`/friends/${b.user.username}`);
  check(r.body.status === "outgoing", "A → B friend request (by username)");
  let n = await notif;
  check(n.actor?.id === a.user.id && !n.read && n.href === "/friends?tab=requests", "B gets notification.new friend_request live");
  r = await RB.get("/friends");
  check(r.body.some((f: any) => f.user.id === a.user.id && f.status === "incoming" && Array.isArray(f.user.ratings) && f.h2h), "B sees incoming request (user card with ratings + h2h)");
  check((await RB.get("/unread")).body.notifications === 1, "B unread notifications = 1");
  notif = A.next("notification.new", (x) => x.kind === "friend_accepted");
  r = await RB.post(`/friends/${a.user.id}/accept`);
  check(r.body.status === "accepted", "B accepts (by user id)");
  check((await notif).actor?.id === b.user.id, "A gets friend_accepted notification");
  check((await RA.get("/friends")).body.some((f: any) => f.user.id === b.user.id && f.status === "accepted"), "A's friend list: B accepted");
  const sugg = await RA.get("/friends/suggestions?limit=5");
  check(Array.isArray(sugg.body) && !sugg.body.some((u: any) => u.id === b.user.id || u.id === a.user.id || u.role === "bot"), "suggestions exclude self, friends and bots");

  console.log("messages");
  const N = 12;
  const sent: string[] = [];
  for (let i = 0; i < N; i++) {
    const live = B.next("message.new", (m) => m.text === `xabar ${i}`);
    r = await RA.post(`/messages/${b.user.id}`, { text: `xabar ${i}` });
    check(r.status === 201 && r.body.from === a.user.id && r.body.to === b.user.id && r.body.kind === "text", i === 0 ? "POST /messages/:peer → 201 ChatMessage" : `sent ${i}`);
    sent.push(r.body.id);
    const m = await live;
    if (i === 0) check(m.id === r.body.id, "B receives message.new live (same id)");
  }
  await sleep(200);
  check(A.count("message.new", (m) => m.from === a.user.id) === N, "sender's own tabs get the echo too");
  r = await RB.get("/unread");
  check(r.body.messages === N && r.body.conversations === 1, `B unread: ${N} messages in 1 conversation`);
  r = await RB.get("/messages");
  check(r.body.length === 1 && r.body[0].peer.id === a.user.id && r.body[0].unread === N && r.body[0].lastMessage.text === `xabar ${N - 1}`, "conversation list: peer, unread, last message");
  check((await RA.get("/messages")).body[0].unread === 0, "sender has 0 unread in the conversation");

  const pages: any[] = [];
  let before: string | undefined;
  for (;;) {
    const page = await RB.get(`/messages/${a.user.username}?limit=5${before ? `&before=${before}` : ""}`);
    pages.push(page.body);
    if (!page.body.hasMore) break;
    before = page.body.messages[0].id;
  }
  const all = pages.reverse().flatMap((p) => p.messages.map((m: any) => m.id));
  check(pages.length === 3 && pages.map((p) => p.messages.length).join(",") === "2,5,5", "history pages of 5 (5,5,2) with hasMore");
  check(JSON.stringify(all) === JSON.stringify(sent), "pages stitched oldest → newest = send order, no gaps/duplicates");
  check((await RB.get(`/messages/${a.user.username}?before=not-a-uuid`)).status === 400, "bad cursor → 400");

  const read = A.next("message.read", (p) => p.readerId === b.user.id);
  r = await RB.post(`/messages/${a.user.username}/read`);
  check(r.body.ok && typeof r.body.at === "number", "B marks the conversation read");
  check((await read).peerId === a.user.id, "A gets message.read (read receipt)");
  check((await RB.get("/unread")).body.messages === 0, "B unread messages = 0");
  const reply = A.next("message.new", (m) => m.from === b.user.id);
  await RB.post(`/messages/${a.user.username}`, { text: "javob" });
  await reply;
  check((await RA.get("/unread")).body.messages === 1, "reply → A has 1 unread");

  console.log("duel invite via message");
  const msgLive = B.next("message.new", (m) => m.kind === "duel_invite");
  const inviteNotif = B.next("notification.new", (x) => x.kind === "duel_invite");
  r = await RA.post(`/messages/${b.user.username}`, { kind: "duel_invite", challenge: { subjectId: "math", mode: "bullet", rated: false } });
  check(r.status === 201 && /^[A-Z0-9]{6}$/.test(r.body.challenge?.code) && r.body.challenge.mode === "bullet", `invite message carries challenge ${r.body.challenge?.code}`);
  const code = r.body.challenge.code as string;
  check((await msgLive).challenge.code === code, "B receives the invite live");
  n = await inviteNotif;
  check(n.href === `/d/${code}` && n.actor.id === a.user.id, "B gets duel_invite notification → /d/:code");
  const ch = await RB.get(`/challenges/${code}`);
  check(ch.body.status === "open" && ch.body.from.id === a.user.id && !ch.body.isMine, "GET /challenges/:code: open, from A");
  r = await RA.post(`/messages/${b.user.username}`, { kind: "duel_invite", code });
  check(r.status === 201 && r.body.challenge.code === code, "invite with an existing own code");
  r = await RB.post(`/messages/${a.user.username}`, { kind: "duel_invite", code });
  check(r.status === 404, "invite with someone else's code → 404");

  A.s.emit("challenge.wait", { code });
  await sleep(300);
  const [fa] = await Promise.all([A.next("match.found"), B.next("match.found"), Promise.resolve(B.s.emit("challenge.accept", { code }))]);
  check(fa.opponent.id === b.user.id, "B accepted the link → duel with A");
  const resA = A.next("notification.new", (x) => x.kind === "duel_result");
  const resB = B.next("notification.new", (x) => x.kind === "duel_result");
  await Promise.all([A.next("duel.end", (p) => p.duelId === fa.duelId), B.next("duel.end", (p) => p.duelId === fa.duelId)]);
  const [na, nb] = await Promise.all([resA, resB]);
  check(na.href === `/duel/${fa.duelId}/result` && nb.href === na.href, "both get duel_result → /duel/:id/result");
  check(na.read && nb.read, "duel_result stored as read when the player was online");

  B.s.close();
  await sleep(300);
  const declined = A.next("rematch.declined");
  A.s.emit("rematch.request", { duelId: fa.duelId });
  check((await declined).reason === "unavailable", "B offline → A's rematch unavailable");
  await sleep(300);
  r = await RB.get("/notifications?limit=50");
  const missed = r.body.items.find((x: any) => x.kind === "rematch_missed");
  check(missed && !missed.read && missed.actor.id === a.user.id, "B (offline) gets an unread rematch_missed notification");

  console.log("notifications");
  const total = r.body.items.length;
  const p1 = await RB.get("/notifications?limit=2");
  const p2 = await RB.get(`/notifications?limit=2&before=${p1.body.items[1].id}`);
  check(p1.body.hasMore && p1.body.items.length === 2 && p2.body.items[0].id !== p1.body.items[1].id && p2.body.items[0].at <= p1.body.items[1].at, `paginated (${total} total, newest first)`);
  const unread0 = (await RB.get("/unread")).body.notifications;
  r = await RB.post("/notifications/read", { ids: [missed.id] });
  check(r.body.unread === unread0 - 1, `mark one read → unread ${unread0} → ${r.body.unread}`);
  r = await RB.post("/notifications/read", {});
  check(r.body.unread === 0, "mark all read → 0");

  console.log("block");
  check((await RB.post(`/friends/${a.user.username}/block`)).body.status === "blocked", "B blocks A");
  check((await RA.post(`/messages/${b.user.username}`, { text: "?" })).status === 403, "A can't message B");
  check((await RA.post(`/friends/${b.user.username}`)).status === 403, "A can't re-request B");
  check(!(await RA.get("/friends")).body.some((f: any) => f.user.id === b.user.id), "A's list hides B's block");
  check((await RB.get("/friends")).body.some((f: any) => f.user.id === a.user.id && f.status === "blocked"), "B's list shows A as blocked");
  await RA.del(`/friends/${b.user.username}`);
  check((await RB.get("/friends")).body.some((f: any) => f.status === "blocked"), "A's DELETE can't lift B's block");
  await RB.del(`/friends/${a.user.username}`);
  check((await RB.get("/friends")).body.length === 0, "B unblocks A");

  console.log("ALL OK");
  A.s.close();
  await pool.end();
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
