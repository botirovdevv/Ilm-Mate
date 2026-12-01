// Auth tests. Part 1 (always): Telegram hash verification with a fake bot token (pure, no server).
// Part 2 (when the server is up at BASE_URL): phone OTP end to end, username onboarding, Telegram login +
// identity linking. For the Telegram e2e part, start the server with the same TELEGRAM_BOT_TOKEN as this script.
//   TELEGRAM_BOT_TOKEN=123456:fake-test-token pnpm dev     (other terminal)
//   TELEGRAM_BOT_TOKEN=123456:fake-test-token pnpm test:auth
import assert from "node:assert/strict";
import { telegramHash, verifyTelegramAuth } from "../src/login/telegram.js";

const BASE = process.env.BASE_URL ?? "http://localhost:4000";
const FAKE = process.env.TELEGRAM_BOT_TOKEN || "123456:fake-test-token";
const now = Math.floor(Date.now() / 1000);
let passed = 0;
const ok = (name: string) => {
  passed++;
  console.log(`  ok  ${name}`);
};

function signed(fields: Record<string, string | number>, token = FAKE) {
  return { ...fields, hash: telegramHash(fields, token) };
}

// ---------- Part 1: Telegram hash ----------
console.log("telegram hash verification");
{
  const tid = 700000000 + Math.floor(Math.random() * 99999999);
  const data = signed({ id: tid, first_name: "Test", username: "tg_tester", auth_date: now });
  const r = verifyTelegramAuth(data, FAKE, 86400, now);
  assert.ok(r.ok && r.user.id === String(tid) && r.user.username === "tg_tester");
  ok("valid payload accepted");
  // Known vector, computed independently: key = sha256(token), hmac-sha256 over "auth_date=1\nfirst_name=A\nid=1".
  const { createHash, createHmac } = await import("node:crypto");
  const manual = createHmac("sha256", createHash("sha256").update("1:x").digest()).update("auth_date=1\nfirst_name=A\nid=1").digest("hex");
  assert.equal(telegramHash({ id: 1, first_name: "A", auth_date: 1 }, "1:x"), manual);
  ok("data_check_string sorted + newline-joined");
  assert.deepEqual(verifyTelegramAuth({ ...data, first_name: "Evil" }, FAKE, 86400, now), { ok: false, reason: "bad_hash" });
  ok("tampered field rejected");
  assert.deepEqual(verifyTelegramAuth(data, "999:other-token", 86400, now), { ok: false, reason: "bad_hash" });
  ok("wrong bot token rejected");
  assert.deepEqual(verifyTelegramAuth(data, FAKE, 86400, now + 86401), { ok: false, reason: "expired" });
  ok("stale auth_date rejected");
  assert.deepEqual(verifyTelegramAuth({ ...data, hash: undefined }, FAKE, 86400, now), { ok: false, reason: "missing_fields" });
  ok("missing hash rejected");
}

// ---------- Part 2: HTTP e2e ----------
async function call(method: string, path: string, body?: unknown, token?: string) {
  const r = await fetch(`${BASE}/api${path}`, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, body: (await r.json()) as any };
}

const up = await fetch(`${BASE}/api/health`).then((r) => r.ok).catch(() => false);
if (!up) {
  console.log(`\nserver not reachable at ${BASE}: skipped HTTP tests (${passed} passed)`);
  process.exit(0);
}

console.log("phone OTP e2e");
const providers = (await call("GET", "/auth/providers")).body;
assert.equal(providers.phone, true);
const phone = `+99890${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`;
let r = await call("POST", "/auth/phone/request", { phone: phone.slice(4) }); // bare 9-digit → +998…
assert.equal(r.status, 200, JSON.stringify(r.body));
assert.equal(r.body.phone, phone);
assert.match(r.body.devCode, /^\d{6}$/, "console sender returns devCode outside production");
const code1: string = r.body.devCode;
ok("request issues a 6-digit code");
r = await call("POST", "/auth/phone/request", { phone });
assert.equal(r.status, 429);
assert.equal(r.body.error, "too_soon");
ok("resend within 60 s is rate-limited");
const wrong = code1 === "000000" ? "111111" : "000000";
r = await call("POST", "/auth/phone/verify", { phone, code: wrong });
assert.equal(r.status, 400);
assert.equal(r.body.attemptsLeft, 4);
ok("wrong code → invalid_code, 4 attempts left");
r = await call("POST", "/auth/phone/verify", { phone, code: code1 });
assert.equal(r.status, 200, JSON.stringify(r.body));
assert.ok(r.body.token && r.body.isNew === true && r.body.needsUsername === true);
assert.equal(r.body.user.phone, undefined, "phone not exposed as a field");
const phoneToken: string = r.body.token;
ok("right code → JWT, new user, needsUsername");
r = await call("POST", "/auth/phone/verify", { phone, code: code1 });
assert.equal(r.status, 400);
ok("code cannot be reused");

let me = await call("GET", "/me", undefined, phoneToken);
assert.equal(me.status, 200);
assert.equal(me.body.ratings.length, 12, "default ratings created (4 subjects × 3 modes)");
assert.ok(me.body.ratings.every((x: any) => x.rating === 1200 && x.provisional));
assert.match(me.body.linked.phone, /^\+998•••••\d\d$/);
ok("/me: 12 default ratings, phone linked (masked)");

const uname = `t_${Math.random().toString(36).slice(2, 10)}`;
assert.equal((await call("POST", "/auth/username", { username: "aziz_dtm" }, phoneToken)).status, 409);
assert.equal((await call("POST", "/auth/username", { username: "bot_x1" }, phoneToken)).status, 400);
r = await call("POST", "/auth/username", { username: uname, name: "Tester" }, phoneToken);
assert.equal(r.status, 200, JSON.stringify(r.body));
assert.equal(r.body.user.username, uname);
assert.equal(r.body.needsUsername, false);
const named: string = r.body.token;
me = await call("GET", "/me", undefined, named);
assert.equal(me.body.username, uname);
const pub = await call("GET", `/users/${uname}`);
assert.equal(pub.body.phone, undefined);
assert.equal(pub.body.linked, undefined);
ok("onboarding: taken/reserved rejected, username set, public profile hides identities");

// Attempt limit on a fresh code (wait out the 60 s resend window is too slow → use another phone).
const phone2 = `+99891${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`;
r = await call("POST", "/auth/phone/request", { phone: phone2 });
const code2: string = r.body.devCode;
const bad = code2 === "123456" ? "654321" : "123456";
for (let i = 0; i < 4; i++) assert.equal((await call("POST", "/auth/phone/verify", { phone: phone2, code: bad })).status, 400);
r = await call("POST", "/auth/phone/verify", { phone: phone2, code: bad });
assert.equal(r.status, 429);
r = await call("POST", "/auth/phone/verify", { phone: phone2, code: code2 });
assert.equal(r.status, 429, "locked even with the right code after 5 failures");
ok("5 wrong attempts lock the code");

if (providers.telegram) {
  console.log("telegram e2e (server shares the fake bot token)");
  const tid = 800000000 + Math.floor(Math.random() * 99999999);
  const payload = signed({ id: tid, first_name: "Tg", last_name: "User", auth_date: Math.floor(Date.now() / 1000) });
  assert.equal((await call("POST", "/auth/telegram", { ...payload, first_name: "X" })).status, 401);
  ok("tampered widget payload → 401");
  r = await call("POST", "/auth/telegram", payload, named); // logged in → links to the phone user
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.user.username, uname);
  assert.equal(r.body.isNew, false);
  r = await call("POST", "/auth/telegram", payload); // later, logged out → same account
  assert.equal(r.body.user.username, uname);
  assert.equal(r.body.user.linked.telegram, true);
  ok("telegram linked to existing user, then logs into it");
} else {
  console.log("telegram e2e skipped (server has no TELEGRAM_BOT_TOKEN)");
}

r = await call("POST", "/auth/dev-login", { username: "aziz_dtm" });
assert.equal(r.status, 200);
assert.ok(r.body.token);
ok("dev-login still works (development)");

console.log(`\nall ${passed} checks passed`);
