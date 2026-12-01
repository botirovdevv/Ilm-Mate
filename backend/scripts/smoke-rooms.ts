// End-to-end smoke test for study rooms + LiveKit. Backend and a LiveKit server must be running, with the backend's
// LIVEKIT_* env pointing at that LiveKit (local: deploy/livekit/dev.sh) and LiveKit's webhook pointing at the backend.
//   pnpm smoke:rooms      (BASE_URL=http://localhost:4000 by default; reads LIVEKIT_* from .env for the checks)
// 1. Create (validation, public/private), list, get by code; join / capacity / rejoin; live `room.updated`.
// 2. Token: role grants (host = roomAdmin + screen share, member = mic + camera, lesson member = mic only),
//    non-member 403, scheduled room → 409 not_started for members; token accepted by LiveKit (/rtc/validate),
//    tampered token rejected.
// 3. Real signaling join with the token (WebSocket /rtc): JoinResponse carries our identity + publish sources;
//    LiveKit's participant_joined / participant_left webhooks reach the backend → liveCount 1 → 0.
// 4. Chat: send + live `room.message` + history; non-member 403.
// 5. Moderation: promote → moderator, moderator can't kick host, kick → `room.kicked` + can't rejoin; leave; close.
// 6. Webhook with a bad signature → 401.
import "dotenv/config";
import { spawn, spawnSync } from "node:child_process";
import { io, type Socket } from "socket.io-client";
import WebSocket from "ws";
import { SignalResponse, TrackSource } from "@livekit/protocol";

const BASE = process.env.BASE_URL ?? "http://localhost:4000";
const LK_URL = process.env.LIVEKIT_URL ?? "";
const LK_HTTP = (process.env.LIVEKIT_API_URL || LK_URL).replace(/^ws(s?):\/\//, "http$1://");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const run = Date.now().toString(36).slice(-5);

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
    patch: (p: string, b: unknown = {}) => call("PATCH", p, b),
    del: (p: string) => call("DELETE", p),
  };
};

class Client {
  s: Socket;
  private waiters: { event: string; pred: (p: any) => boolean; resolve: (p: any) => void }[] = [];
  constructor(token: string) {
    this.s = io(BASE, { auth: { token }, transports: ["websocket"] });
    this.s.onAny((event: string, payload: any) => {
      for (const w of [...this.waiters]) {
        if (w.event === event && w.pred(payload)) {
          this.waiters.splice(this.waiters.indexOf(w), 1);
          w.resolve(payload);
        }
      }
    });
  }
  connected() {
    return new Promise<void>((resolve) => (this.s.connected ? resolve() : this.s.once("connect", () => resolve())));
  }
  wait(event: string, pred: (p: any) => boolean = () => true, ms = 8000) {
    return new Promise<any>((resolve, reject) => {
      const w = { event, pred, resolve };
      this.waiters.push(w);
      setTimeout(() => {
        const i = this.waiters.indexOf(w);
        if (i >= 0) {
          this.waiters.splice(i, 1);
          reject(new Error(`timeout waiting for ${event}`));
        }
      }, ms);
    });
  }
}

const jwtPayload = (t: string) => JSON.parse(Buffer.from(t.split(".")[1], "base64url").toString()) as any;

/** LiveKit's token check endpoint: 200 when the server accepts the token. */
async function lkValidate(token: string) {
  const r = await fetch(`${LK_HTTP}/rtc/validate?access_token=${encodeURIComponent(token)}`);
  return r.status;
}

/** Opens the LiveKit signaling WebSocket with a token and returns the JoinResponse + the socket. */
function lkJoin(url: string, token: string) {
  return new Promise<{ ws: WebSocket; join: any }>((resolve, reject) => {
    const ws = new WebSocket(`${url.replace(/\/$/, "")}/rtc?access_token=${encodeURIComponent(token)}&auto_subscribe=1&sdk=js&version=2.0.0&protocol=15`);
    const timer = setTimeout(() => reject(new Error("no JoinResponse from LiveKit")), 8000);
    ws.on("message", (data: Buffer) => {
      const msg = SignalResponse.fromBinary(new Uint8Array(data));
      if (msg.message.case === "join") {
        clearTimeout(timer);
        resolve({ ws, join: msg.message.value });
      }
    });
    ws.on("unexpected-response", (_req, res) => {
      clearTimeout(timer);
      reject(new Error(`LiveKit refused the token: HTTP ${res.statusCode}`));
    });
    ws.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
  });
}

async function main() {
  console.log(`smoke:rooms against ${BASE} (LiveKit ${LK_URL || "off"})`);
  const [A, B, C, D] = await Promise.all(["host", "bek", "cora", "dina"].map((n) => login(`rm_${n}_${run}`)));
  const a = rest(A.token), b = rest(B.token), c = rest(C.token), d = rest(D.token);
  const ca = new Client(A.token), cb = new Client(B.token), cc = new Client(C.token);
  await Promise.all([ca.connected(), cb.connected(), cc.connected()]);

  console.log("1. create / list / join");
  const cfg = await a.get("/rooms/config");
  check(cfg.status === 200 && cfg.body.livekit === true && cfg.body.url === LK_URL, "GET /rooms/config → livekit on with the public URL");
  check((await a.post("/rooms", { name: "ab", subjectId: "math" })).status === 400, "name < 3 chars → 400");
  check((await a.post("/rooms", { name: "Test", subjectId: "chemistry" })).status === 400, "unknown subject → 400");
  const created = await a.post("/rooms", { name: `Kechki fokus ${run}`, type: "focus", subjectId: "math", topic: "Logarifmlar", capacity: 2 });
  check(created.status === 201, "POST /rooms → 201");
  const room = created.body;
  check(/^[A-Z2-9]{6}$/.test(room.code) && room.myRole === "host" && room.memberCount === 1 && room.topic === "Logarifmlar", "host is in the room with a 6-char code");
  const priv = (await a.post("/rooms", { name: `Yopiq ${run}`, subjectId: "physics", visibility: "private" })).body;
  check(priv.visibility === "private", "private room created");
  const listB = (await b.get("/rooms")).body as any[];
  check(listB.some((r) => r.id === room.id) && !listB.some((r) => r.id === priv.id), "B's list has the public room, not the private one");
  check(((await a.get("/rooms?scope=mine")).body as any[]).some((r) => r.id === priv.id), "host sees the private room in scope=mine");
  check((await b.get(`/rooms/${room.code.toLowerCase()}`)).body.id === room.id, "GET /rooms/:code (case-insensitive)");
  check((await b.get(`/rooms/ZZZZZZ`)).status === 404, "unknown code → 404");

  const seenByA = ca.wait("room.updated", (p) => p.id === room.id && p.memberCount === 2);
  const joined = await b.post(`/rooms/${room.code}/join`);
  check(joined.status === 200 && joined.body.myRole === "member", "B joins → member");
  check((await seenByA).members.some((m: any) => m.id === B.user.id), "A gets room.updated with B in members");
  check((await b.post(`/rooms/${room.code}/join`)).status === 200, "joining again is idempotent");
  const full = await c.post(`/rooms/${room.code}/join`);
  check(full.status === 409 && full.body.error === "room_full", "C → 409 room_full (capacity 2)");
  check((await c.post(`/rooms/${priv.code}/join`)).status === 200, "C joins the private room with its code");

  console.log("2. tokens + grants");
  const noTok = await c.post(`/rooms/${room.code}/token`);
  check(noTok.status === 403 && noTok.body.error === "not_member", "non-member token → 403");
  const ta = (await a.post(`/rooms/${room.code}/token`)).body;
  const tb = (await b.post(`/rooms/${room.code}/token`)).body;
  check(ta.url === LK_URL && ta.role === "host" && tb.role === "member", "token response has url + role");
  const pa = jwtPayload(ta.token), pb = jwtPayload(tb.token);
  check(pa.sub === A.user.id && pa.video.room === room.id && pa.video.roomJoin === true && pa.video.roomAdmin === true, "host token: identity, room, roomAdmin");
  check(pa.video.canPublishSources.includes("screen_share"), "host may share the screen");
  check(pb.sub === B.user.id && !pb.video.roomAdmin && JSON.stringify([...pb.video.canPublishSources].sort()) === '["camera","microphone"]', "member: mic + camera, no admin");
  check(JSON.parse(pb.metadata).role === "member" && pb.name, "token carries name + metadata");
  check((await lkValidate(ta.token)) === 200 && (await lkValidate(tb.token)) === 200, "LiveKit accepts both tokens (/rtc/validate)");
  const forged = tb.token.slice(0, -4) + (tb.token.endsWith("AAAA") ? "BBBB" : "AAAA");
  check((await lkValidate(forged)) === 401, "LiveKit rejects a tampered token");

  const lesson = (await a.post("/rooms", { name: `Dars ${run}`, type: "lesson", subjectId: "math", scheduledAt: Date.now() + 3600_000 })).body;
  check(lesson.status === "scheduled", "scheduled room → status scheduled");
  await d.post(`/rooms/${lesson.code}/join`);
  const early = await d.post(`/rooms/${lesson.code}/token`);
  check(early.status === 409 && early.body.error === "not_started" && early.body.startsAt === lesson.scheduledAt, "member before start → 409 not_started");
  check((await a.post(`/rooms/${lesson.code}/token`)).status === 200, "host gets a token before the start");
  await a.patch(`/rooms/${lesson.code}`, { scheduledAt: null });
  const lt = await d.post(`/rooms/${lesson.code}/token`);
  check(lt.status === 200 && JSON.stringify(jwtPayload(lt.body.token).video.canPublishSources) === '["microphone"]', "lesson member: microphone only");

  console.log("3. real LiveKit join + webhooks");
  const { ws, join } = await lkJoin(tb.url, tb.token);
  check(join.participant.identity === B.user.id && join.room.name === room.id, "signaling join with our token: identity = user id, room = room id");
  const srcs = (join.participant.permission?.canPublishSources ?? []) as TrackSource[];
  check(srcs.includes(TrackSource.MICROPHONE) && srcs.includes(TrackSource.CAMERA) && !srcs.includes(TrackSource.SCREEN_SHARE), "LiveKit applied member grants (no screen share)");
  ws.close();
  await sleep(500);
  // A signaling-only client never connects media, so LiveKit sends participant_joined only for a real WebRTC
  // participant: use the `lk` CLI (same identity, publishes a demo video track over UDP/TCP).
  const lkBin = spawnSync("lk", ["--version"]).status === 0;
  if (!lkBin) console.log("  --  `lk` CLI not installed: skipping the media join / webhook checks (brew install livekit-cli)");
  else {
    // The aborted signaling join above may still be leaving; make sure B is in the room before the media join.
    await sleep(1000);
    await b.post(`/rooms/${room.code}/join`);
    const live1 = ca.wait("room.updated", (p) => p.id === room.id && p.liveCount === 1, 20000);
    const child = spawn("lk", ["room", "join", "--identity", B.user.id, "--publish-demo", room.id], {
      env: { ...process.env, LK_NO_SKILLS_PROMPT: "1", LIVEKIT_URL: LK_HTTP },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    try {
      const u1 = await live1;
      check(u1.members.find((m: any) => m.id === B.user.id)?.live === true, "participant_joined webhook → B live, liveCount 1");
      await sleep(1500);
      check(/publish/i.test(out), "lk published a track to the room");
    } finally {
      const live0 = ca.wait("room.updated", (p) => p.id === room.id && p.liveCount === 0, 30000);
      child.kill("SIGINT");
      const u0 = await live0;
      check(!u0.members.some((m: any) => m.id === B.user.id), "participant_left webhook → B out of the room");
    }
  }
  check((await b.post(`/rooms/${room.code}/join`)).status === 200, "B rejoins");

  console.log("4. chat");
  const msgB = cb.wait("room.message", (m) => m.roomId === room.id);
  const sent = await a.post(`/rooms/${room.code}/messages`, { text: "Salom, boshladik!" });
  check(sent.status === 201 && sent.body.from.id === A.user.id, "POST message → 201");
  check((await msgB).text === "Salom, boshladik!", "B gets room.message live");
  await b.post(`/rooms/${room.code}/messages`, { text: "Tayyorman" });
  const hist = (await b.get(`/rooms/${room.code}/messages?limit=10`)).body;
  check(hist.messages.length === 2 && hist.messages[0].text === "Salom, boshladik!" && hist.messages[1].text === "Tayyorman", "history oldest → newest");
  const page = (await b.get(`/rooms/${room.code}/messages?limit=1`)).body;
  check(page.hasMore && page.messages[0].text === "Tayyorman", "pagination: limit 1 → newest + hasMore");
  check((await b.get(`/rooms/${room.code}/messages?before=${page.messages[0].id}&limit=5`)).body.messages[0].text === "Salom, boshladik!", "before cursor");
  check((await c.post(`/rooms/${room.code}/messages`, { text: "hi" })).status === 403, "non-member can't chat");
  check((await b.post(`/rooms/${room.code}/messages`, { text: "   " })).status === 400, "empty message → 400");

  console.log("5. moderation");
  check((await b.post(`/rooms/${room.code}/members/${A.user.id}`, { action: "kick" })).status === 403, "member can't kick");
  const prom = await a.post(`/rooms/${room.code}/members/${B.user.id}`, { action: "promote" });
  check(prom.status === 200 && prom.body.members.find((m: any) => m.id === B.user.id).role === "moderator", "host promotes B → moderator");
  const tb2 = jwtPayload((await b.post(`/rooms/${room.code}/token`)).body.token);
  check(tb2.video.roomAdmin === true && tb2.video.canPublishSources.includes("screen_share"), "moderator token: roomAdmin + screen share");
  check((await b.post(`/rooms/${room.code}/members/${A.user.id}`, { action: "kick" })).status === 403, "moderator can't kick the host");
  check((await b.patch(`/rooms/${room.code}`, { type: "quiz" })).body.type === "quiz", "moderator switches the room mode");
  await a.post(`/rooms/${room.code}/members/${B.user.id}`, { action: "demote" });
  // Capacity is 2: B leaves, C takes the seat, the host kicks C.
  await b.post(`/rooms/${room.code}/leave`);
  check((await b.get(`/rooms/${room.code}`)).body.myRole === null, "B left → myRole null");
  check((await c.post(`/rooms/${room.code}/join`)).status === 200, "C takes the free seat");
  const kicked = cc.wait("room.kicked", (p) => p.roomId === room.id);
  check((await a.post(`/rooms/${room.code}/members/${C.user.id}`, { action: "kick" })).status === 200, "host kicks C");
  await kicked;
  console.log("  ok  C gets room.kicked");
  const back = await c.post(`/rooms/${room.code}/join`);
  check(back.status === 403 && back.body.error === "kicked", "kicked member can't rejoin");
  const mute = await a.post(`/rooms/${room.code}/members/${A.user.id}`, { action: "mute" });
  check(mute.status === 400, "can't moderate yourself");

  console.log("6. close + webhook signature");
  check((await b.del(`/rooms/${room.code}`)).status === 403, "only the host closes");
  check((await a.del(`/rooms/${room.code}`)).status === 200, "host closes the room");
  const closed = await b.post(`/rooms/${room.code}/join`);
  check(closed.status === 410, "join a closed room → 410");
  check(!((await b.get("/rooms")).body as any[]).some((r) => r.id === room.id), "closed room left the list");
  const bad = await fetch(`${BASE}/api/livekit/webhook`, {
    method: "POST",
    headers: { "content-type": "application/webhook+json", authorization: "bad" },
    body: JSON.stringify({ event: "participant_joined", room: { name: room.id }, participant: { identity: B.user.id } }),
  });
  check(bad.status === 401, "webhook with a bad signature → 401");

  await a.del(`/rooms/${priv.code}`);
  await a.del(`/rooms/${lesson.code}`);
  for (const cl of [ca, cb, cc]) cl.s.disconnect();
  console.log("smoke:rooms passed");
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
