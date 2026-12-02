// End-to-end smoke test: two real users queue, get matched, play a full Blitz duel over Socket.IO,
// then the duel record is fetched over REST. Run with the server up:  pnpm smoke
import { io, type Socket } from "socket.io-client";

const BASE = process.env.BASE_URL ?? "http://localhost:4000";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function login(username: string) {
  const r = await fetch(`${BASE}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username }) });
  if (!r.ok) throw new Error(`login ${username}: ${r.status}`);
  return (await r.json()) as { token: string; user: { id: string; username: string } };
}

function player(name: string, token: string, accuracy: number) {
  const s: Socket = io(BASE, { auth: { token }, transports: ["websocket"] });
  const log: string[] = [];
  let duelId = "";
  const done = new Promise<{ duelId: string; end: any }>((resolve, reject) => {
    s.on("connect_error", (e) => reject(e));
    s.on("match.found", (p: any) => { duelId = p.duelId; log.push(`match vs ${p.opponent.username} (${p.opponent.rating})`); });
    s.on("question.show", async (p: any) => {
      // Answer after a short think; correct with the given probability (we don't know the key — pick a random option).
      await sleep(300 + Math.random() * 700);
      const opt = p.question.options[Math.floor(Math.random() * p.question.options.length)];
      s.emit("answer.submit", { questionId: p.question.id, answer: [opt.id], confident: false });
    });
    s.on("question.result", (p: any) => log.push(`q${p.index + 1}: me ${p.me.isCorrect ? "✓" : "✗"} opp ${p.opponent ? (p.opponent.isCorrect ? "✓" : "✗") : "…"} · ${p.score.me}:${p.score.opponent}`));
    s.on("duel.end", (p: any) => { log.push(`END ${p.outcome} ${p.score.me}:${p.score.opponent} rating ${p.rating.before}→${p.rating.after} suspicious ${p.integrity?.me?.suspicious} [${p.integrity?.me?.reasons?.join(",") ?? "?"}]`); resolve({ duelId, end: p }); s.close(); });
  });
  void accuracy;
  return { s, log, done, name };
}

async function main() {
  const [a, b] = await Promise.all([login("aziz_dtm"), login("sardor_07")]);
  const pa = player("aziz", a.token, 0.6);
  const pb = player("sardor", b.token, 0.6);
  await sleep(300);
  for (const p of [pa, pb]) p.s.emit("queue.join", { subjectId: "math", mode: "blitz", rated: true, language: "uz" });
  const timeout = setTimeout(() => { console.error("TIMEOUT"); process.exit(1); }, 120_000);
  const [ra] = await Promise.all([pa.done, pb.done]);
  clearTimeout(timeout);
  console.log("aziz:\n  " + pa.log.join("\n  "));
  console.log("sardor:\n  " + pb.log.join("\n  "));
  const rec = await fetch(`${BASE}/api/duels/${ra.duelId}`, { headers: { authorization: `Bearer ${a.token}` } }).then((r) => r.json());
  console.log(`REST record: ${rec.questions?.length} questions, outcome ${rec.end?.outcome}, delta ${rec.end?.rating?.delta}, integrity ${JSON.stringify(rec.end?.integrity)}`);
  if (!rec.end?.integrity || typeof rec.end.integrity.me?.suspicious !== "boolean") { console.error("integrity missing from REST record"); process.exit(1); }
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
