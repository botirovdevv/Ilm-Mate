// Email + password login end to end (pnpm test:email). Needs a running server in development with the console mailer
// (no RESEND_API_KEY): links are read from GET /api/auth/email/dev-outbox.
//   pnpm dev                  (other terminal)
//   BASE_URL=http://localhost:4000 pnpm test:email
// Start the server with a short resend gap so the script doesn't wait a minute per address:
//   EMAIL_RESEND_SEC=3 pnpm dev    +    EMAIL_RESEND_SEC=3 BASE_URL=… pnpm test:email
// Each scenario sends its own X-Forwarded-For (the server trusts one proxy hop) so per-IP limits don't collide.
import assert from "node:assert/strict";

const BASE = process.env.BASE_URL ?? "http://localhost:4000";
const run = Date.now().toString(36);
const GAP = Number(process.env.EMAIL_RESEND_SEC ?? 60);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const waitGap = () => sleep(GAP * 1000 + 300);
let passed = 0;
const ok = (name: string) => {
  passed++;
  console.log(`  ok  ${name}`);
};
let ipSeq = Math.floor(Math.random() * 200);
const newIp = () => `10.${(ipSeq >> 8) & 255}.${ipSeq++ & 255}.${Math.floor(Math.random() * 250) + 1}`;

async function call(method: string, path: string, body?: unknown, opts: { token?: string; ip?: string } = {}) {
  const r = await fetch(`${BASE}/api${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": opts.ip ?? newIp(),
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, body: (await r.json()) as any };
}

interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
  at: number;
}
const outbox = async (to: string): Promise<Mail[]> => (await call("GET", `/auth/email/dev-outbox?to=${encodeURIComponent(to)}`)).body;
/** Token from the newest email to `to` whose link contains `path`. */
async function tokenFrom(to: string, path: string) {
  const mails = await outbox(to);
  for (const m of mails) {
    const match = m.text.match(new RegExp(`${path}\\?token=([A-Za-z0-9_-]+)`));
    if (match) return { token: match[1], mail: m };
  }
  throw new Error(`no ${path} email for ${to}`);
}
const email = (tag: string) => `t_${run}_${tag}@example.com`;

const up = await fetch(`${BASE}/api/health`).then((r) => r.ok).catch(() => false);
if (!up) {
  console.log(`server not reachable at ${BASE}`);
  process.exit(1);
}
const providers = (await call("GET", "/auth/providers")).body;
assert.equal(providers.email, true, "providers.email");
ok("providers: email true");
const probe = await call("GET", "/auth/email/dev-outbox");
assert.equal(probe.status, 200, "dev-outbox needs NODE_ENV != production and no RESEND_API_KEY");

console.log("sign-up → verify → login");
const A = email("a");
const PW = "correct horse 1";
let tokenA: string;
let userA: any;
{
  const ip = newIp();
  // Validation
  assert.equal((await call("POST", "/auth/email/register", { email: "not-an-email", password: PW }, { ip })).body.error, "invalid_email");
  const weak = await call("POST", "/auth/email/register", { email: A, password: "short" }, { ip });
  assert.equal(weak.status, 400);
  assert.equal(weak.body.error, "weak_password");
  ok("invalid email / short password rejected (400)");

  const r = await call("POST", "/auth/email/register", { email: `  ${A.toUpperCase()} `, password: PW, name: "Aziza Test" }, { ip });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.email, A);
  assert.equal(r.body.devToken, undefined);
  ok("register → 200 (email normalized), no token in response");

  const { token, mail } = await tokenFrom(A, "/verify-email");
  assert.match(mail.subject, /tasdiqlang/);
  assert.match(mail.html, /Emailni tasdiqlash/);
  ok("verification email (Uzbek, HTML + text) with link");

  const before = await call("POST", "/auth/email/login", { email: A, password: PW });
  assert.equal(before.status, 403);
  assert.equal(before.body.error, "email_not_verified");
  const wrongBefore = await call("POST", "/auth/email/login", { email: A, password: "wrong password" });
  assert.equal(wrongBefore.status, 401);
  ok("login before verification → 403 email_not_verified (wrong password → 401)");

  const bad = await call("POST", "/auth/email/verify", { token: "x".repeat(43) });
  assert.equal(bad.body.error, "invalid_token");
  const v = await call("POST", "/auth/email/verify", { token });
  assert.equal(v.status, 200, JSON.stringify(v.body));
  assert.ok(v.body.token && v.body.isNew === true && v.body.needsUsername === true);
  assert.match(v.body.user.username, /^t_|^user_/);
  assert.equal(v.body.user.name, "Aziza Test");
  assert.equal(v.body.user.linked.email, "t_•••@example.com");
  assert.equal(v.body.user.passwordHash, undefined);
  tokenA = v.body.token;
  ok("verify → session (isNew, needsUsername, linked.email masked, no hash)");

  const again = await call("POST", "/auth/email/verify", { token });
  assert.equal(again.body.error, "invalid_token");
  ok("verification link is single use");

  const u = await call("POST", "/auth/username", { username: `em_${run}`.slice(0, 20) }, { token: tokenA });
  assert.equal(u.status, 200);
  assert.equal(u.body.needsUsername, false);
  tokenA = u.body.token;
  userA = u.body.user;
  const me = await call("GET", "/me", undefined, { token: tokenA });
  assert.equal(me.status, 200);
  assert.equal(me.body.linked.email, "t_•••@example.com");
  assert.equal(me.body.ratings.length, 12);
  ok("username onboarding + /me (12 default ratings, linked.email)");

  const l = await call("POST", "/auth/email/login", { email: A.toUpperCase(), password: PW });
  assert.equal(l.status, 200);
  assert.equal(l.body.user.id, userA.id);
  assert.equal(l.body.isNew, false);
  assert.equal(l.body.needsUsername, false);
  ok("login with verified email → same user");

  const w = await call("POST", "/auth/email/login", { email: A, password: "wrong password" });
  assert.equal(w.status, 401);
  assert.equal(w.body.error, "invalid_credentials");
  const nobody = await call("POST", "/auth/email/login", { email: email("nobody"), password: PW });
  assert.equal(nobody.status, 401);
  assert.equal(nobody.body.error, "invalid_credentials");
  ok("wrong password / unknown email → 401 invalid_credentials (same error)");
}

console.log("register again with a taken email (no enumeration)");
{
  await waitGap();
  const r = await call("POST", "/auth/email/register", { email: A, password: "another pass 2" });
  assert.equal(r.status, 200);
  const mails = await outbox(A);
  assert.match(mails[0].subject, /allaqachon/);
  assert.ok(mails[0].text.includes("/forgot-password"));
  const l = await call("POST", "/auth/email/login", { email: A, password: "another pass 2" });
  assert.equal(l.status, 401);
  ok("same 200 response; owner gets an 'already registered' email; password unchanged");
}

console.log("resend verification");
{
  const B = email("b");
  const ip = newIp();
  await call("POST", "/auth/email/register", { email: B, password: PW }, { ip });
  const first = await tokenFrom(B, "/verify-email");
  const soon = await call("POST", "/auth/email/resend", { email: B }, { ip });
  assert.equal(soon.status, 429);
  assert.equal(soon.body.error, "too_soon");
  assert.ok(soon.body.retryAfter > 0 && soon.body.retryAfter <= GAP);
  ok("resend within the gap → 429 too_soon (+retryAfter)");
  const none = await call("POST", "/auth/email/resend", { email: email("never") });
  assert.deepEqual(none.body, { ok: true });
  assert.equal((await outbox(email("never"))).length, 0);
  ok("resend for an unknown address → { ok: true }, nothing sent");
  // Older link still works only until a new one is issued: verify with the first one.
  const v = await call("POST", "/auth/email/verify", { token: first.token });
  assert.equal(v.status, 200);
  ok("verify with the first link works");
  const B2 = email("b2");
  await call("POST", "/auth/email/register", { email: B2, password: PW, name: "Bek" });
  const old = await tokenFrom(B2, "/verify-email");
  await waitGap();
  assert.deepEqual((await call("POST", "/auth/email/resend", { email: B2 })).body, { ok: true });
  const fresh = await tokenFrom(B2, "/verify-email");
  assert.notEqual(fresh.token, old.token);
  assert.equal((await call("POST", "/auth/email/verify", { token: old.token })).body.error, "invalid_token");
  const v2 = await call("POST", "/auth/email/verify", { token: fresh.token });
  assert.equal(v2.status, 200);
  assert.equal(v2.body.user.name, "Bek");
  ok("resend after the gap → new link (old one dead), keeps name + password");
}

console.log("forgot / reset password");
{
  await waitGap();
  const ip = newIp();
  const f = await call("POST", "/auth/email/forgot", { email: A }, { ip });
  assert.deepEqual(f.body, { ok: true });
  const unknown = await call("POST", "/auth/email/forgot", { email: email("ghost") });
  assert.deepEqual(unknown.body, { ok: true });
  assert.equal((await outbox(email("ghost"))).length, 0);
  ok("forgot → { ok: true } for known and unknown addresses (no leak)");

  const { token, mail } = await tokenFrom(A, "/reset-password");
  assert.match(mail.subject, /tiklash/);
  const weak = await call("POST", "/auth/email/reset", { token, password: "short" });
  assert.equal(weak.body.error, "weak_password");
  const NEW = "brand new pass 3";
  const r = await call("POST", "/auth/email/reset", { token, password: NEW });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.user.id, userA.id);
  assert.ok(r.body.token);
  ok("reset → new password set + session");
  assert.equal((await call("POST", "/auth/email/reset", { token, password: "yet another 4" })).body.error, "invalid_token");
  ok("reset link is single use");
  assert.equal((await call("POST", "/auth/email/login", { email: A, password: PW })).status, 401);
  assert.equal((await call("POST", "/auth/email/login", { email: A, password: NEW })).status, 200);
  assert.match((await outbox(A))[0].subject, /o‘zgartirildi/);
  ok("old password refused, new one works, 'password changed' email sent");

  const tooSoon = await call("POST", "/auth/email/forgot", { email: A }, { ip });
  assert.equal(tooSoon.body.error, "too_soon");
  ok("forgot again within the gap → 429 too_soon");

  // change password when logged in
  const wrong = await call("POST", "/auth/email/password", { currentPassword: "nope nope", newPassword: "changed pass 5" }, { token: tokenA });
  assert.equal(wrong.body.error, "wrong_password");
  const c = await call("POST", "/auth/email/password", { currentPassword: NEW, newPassword: "changed pass 5" }, { token: tokenA });
  assert.deepEqual(c.body, { ok: true });
  assert.equal((await call("POST", "/auth/email/login", { email: A, password: "changed pass 5" })).status, 200);
  assert.equal((await call("POST", "/auth/email/password", { currentPassword: "x", newPassword: "changed pass 6" })).status, 401);
  ok("change password: wrong current → 400, right → ok, no token → 401");
}

console.log("link email + password to an existing account");
{
  const dev = await call("POST", "/auth/dev-login", { username: `lk_${run}`.slice(0, 20) });
  assert.equal(dev.status, 200, "dev-login must be on (development)");
  const tok = dev.body.token;
  const noPw = await call("POST", "/auth/email/password", { currentPassword: "whatever1", newPassword: "whatever2" }, { token: tok });
  assert.equal(noPw.body.error, "no_password");
  ok("change password without an email login → 400 no_password");
  const taken = await call("POST", "/auth/email/register", { email: A, password: PW }, { token: tok });
  assert.equal(taken.status, 409);
  assert.equal(taken.body.error, "email_in_use");
  ok("linking an email owned by another account → 409 email_in_use");
  const L = email("link");
  const r = await call("POST", "/auth/email/register", { email: L, password: PW }, { token: tok });
  assert.equal(r.status, 200);
  const { token, mail } = await tokenFrom(L, "/verify-email");
  assert.match(mail.subject, /ulash/);
  const v = await call("POST", "/auth/email/verify", { token });
  assert.equal(v.status, 200);
  assert.equal(v.body.user.id, dev.body.user.id);
  assert.equal(v.body.linked, true);
  assert.equal(v.body.isNew, false);
  const l = await call("POST", "/auth/email/login", { email: L, password: PW });
  assert.equal(l.body.user.id, dev.body.user.id);
  ok("register with Bearer → link email → verify → login reaches the same account");
  const twice = await call("POST", "/auth/email/register", { email: email("link2"), password: PW }, { token: tok });
  assert.equal(twice.body.error, "already_linked");
  ok("second email on the same account → 409 already_linked");
  const pub = await call("GET", `/users/${dev.body.user.username}`);
  assert.equal(JSON.stringify(pub.body).includes(L), false);
  ok("public profile does not expose the login email");
}

console.log("rate limits");
{
  // Per IP: 20 email requests per hour (different addresses).
  const ip = newIp();
  let limited: any = null;
  for (let i = 0; i < 25; i++) {
    const r = await call("POST", "/auth/email/forgot", { email: email(`ip${i}`) }, { ip });
    if (r.status === 429) {
      limited = { i, ...r.body };
      break;
    }
  }
  assert.ok(limited, "IP limit not reached");
  assert.equal(limited.i, 20);
  assert.equal(limited.error, "too_many_requests");
  ok("per IP: 21st email request within an hour → 429 too_many_requests");

  // Per address: 5 emails per hour.
  const H = email("hourly");
  const hIp = newIp();
  const statuses: number[] = [];
  for (let i = 0; i < 6; i++) {
    if (i) await waitGap();
    const r = await call("POST", "/auth/email/forgot", { email: H }, { ip: hIp });
    statuses.push(r.status);
    if (i === 5) assert.equal(r.body.error, "too_many_requests");
  }
  assert.deepEqual(statuses, [200, 200, 200, 200, 200, 429]);
  ok("per address: 6th email within an hour → 429 too_many_requests");

  const C = email("brute");
  const loginIp = newIp();
  let st = 0;
  for (let i = 0; i < 10; i++) st = (await call("POST", "/auth/email/login", { email: A, password: `wrong-${i}-xx` }, { ip: loginIp })).status;
  assert.equal(st, 401);
  const locked = await call("POST", "/auth/email/login", { email: A, password: "changed pass 5" }, { ip: newIp() });
  assert.equal(locked.status, 429);
  assert.equal(locked.body.error, "too_many_attempts");
  ok("per email: 10 failed logins → 429 too_many_attempts even with the right password / another IP");
  let ipLocked = 0;
  const bruteIp = newIp();
  for (let i = 0; i < 51; i++) {
    const r = await call("POST", "/auth/email/login", { email: `${C.replace("@", `${i}@`)}`, password: "wrong pass xx" }, { ip: bruteIp });
    if (r.status === 429) {
      ipLocked = i;
      break;
    }
  }
  assert.equal(ipLocked, 50);
  ok("per IP: 51st login attempt in 15 min → 429");
  const tokIp = newIp();
  let tokLocked = 0;
  for (let i = 0; i < 31; i++) {
    const r = await call("POST", "/auth/email/verify", { token: `${"y".repeat(40)}${i}` }, { ip: tokIp });
    if (r.status === 429) {
      tokLocked = i;
      break;
    }
  }
  assert.equal(tokLocked, 30);
  ok("per IP: 31st token check in 15 min → 429");
}

console.log(`\n${passed} passed`);
process.exit(0);
