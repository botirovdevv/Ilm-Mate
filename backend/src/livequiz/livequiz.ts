// Live Quiz (Kahoot-style, host-led). Sessions live in memory (one process, like activeDuels); finished sessions are
// saved to `live_quizzes`. The server owns the timer, the answer key and the scoring; every change pushes `lq.state`
// to each participant from their own perspective (host: everything; players: their own answer and rank).
import { randomInt } from "node:crypto";
import { and, eq, ne, sql } from "drizzle-orm";
import { db, schema } from "../db/index.js";
import type { LiveQuizCreatePayload, LiveQuizHostAction, LiveQuizPhase, LiveQuizPlayer, LiveQuizState } from "../contract/events.js";
import type { Question } from "../contract/domain.js";
import { emitToUser } from "../realtime/hub.js";
import { toFull } from "../realtime/data.js";
import { HttpError } from "../notebooks/notebooks.js";

const MAX_PLAYERS = 100;
/** A session is dropped this long after it ended, or after this total lifetime. */
const ENDED_TTL_MS = 30 * 60_000;
const MAX_LIFETIME_MS = 4 * 3600_000;
const GRACE_MS = 600;
const SUBJECT_TITLE: Record<string, string> = { math: "Matematika", physics: "Fizika", uzlang: "Ona tili", history: "Tarix" };

// Words a nickname may not contain (Uzbek / Russian / English, lower-case, apostrophes stripped).
const BAD_WORDS = ["jalab", "qanjiq", "suka", "blyat", "bly", "xuy", "hui", "pizd", "eblan", "dolboyob", "fuck", "shit", "bitch", "dick", "porn", "sex", "nigg", "gandon", "mudak", "skay"];

export function cleanNickname(raw: string) {
  const nick = raw.normalize("NFC").replace(/\s+/g, " ").trim();
  if (nick.length < 2 || nick.length > 20) throw new HttpError(400, "bad_nickname");
  if (!/^[\p{L}\p{N} _.‘’ʻ'-]+$/u.test(nick)) throw new HttpError(400, "bad_nickname");
  const flat = nick.toLowerCase().replace(/[^a-zа-яё0-9]/g, "");
  if (BAD_WORDS.some((w) => flat.includes(w))) throw new HttpError(400, "nickname_blocked");
  return nick;
}

interface Player {
  id: string;
  nickname: string;
  avatarColor: string;
  score: number;
  streak: number;
  correct: number;
  joinedAt: number;
  /** answers[index] = { optionId, ms } */
  answers: Map<number, { optionId: string; ms: number; points: number; correct: boolean }>;
}

interface Session {
  pin: string;
  title: string;
  subjectId: string;
  host: { id: string; username: string; name: string; avatarColor: string };
  questions: Question[];
  timeSec: number;
  phase: LiveQuizPhase;
  index: number;
  shownAt: number;
  endsAt: number | null;
  players: Map<string, Player>;
  kicked: Set<string>;
  timer: NodeJS.Timeout | null;
  createdAt: number;
  endedAt: number | null;
}

const sessions = new Map<string, Session>();
/** host id → pin of their open session (one at a time). */
const byHost = new Map<string, string>();

function newPin() {
  for (let i = 0; i < 50; i++) {
    const pin = String(randomInt(100000, 1000000));
    if (!sessions.has(pin)) return pin;
  }
  throw new HttpError(503, "busy");
}

export function getSession(pin: string) {
  return sessions.get(String(pin).trim());
}

function ranked(s: Session): LiveQuizPlayer[] {
  const list = [...s.players.values()].sort((a, b) => b.score - a.score || a.joinedAt - b.joinedAt);
  let rank = 0;
  let prev = -1;
  return list.map((p, i) => {
    if (p.score !== prev) rank = i + 1;
    prev = p.score;
    return { id: p.id, nickname: p.nickname, avatarColor: p.avatarColor, score: p.score, rank, streak: p.streak, correct: p.correct, answered: s.phase === "question" && p.answers.has(s.index) };
  });
}

/** State as one viewer sees it. */
export function stateFor(s: Session, viewerId: string): LiveQuizState {
  const isHost = viewerId === s.host.id;
  const all = ranked(s);
  const q = s.index >= 0 ? s.questions[s.index] : undefined;
  const revealed = s.phase === "reveal" || s.phase === "leaderboard" || s.phase === "ended";
  const counts: Record<string, number> = {};
  if (q && revealed) {
    for (const o of q.options) counts[o.id] = 0;
    for (const p of s.players.values()) {
      const a = p.answers.get(s.index);
      if (a) counts[a.optionId] = (counts[a.optionId] ?? 0) + 1;
    }
  }
  const mine = s.players.get(viewerId);
  const myRow = all.find((r) => r.id === viewerId);
  const myAnswer = mine?.answers.get(s.index);
  let players: LiveQuizPlayer[] = [];
  if (s.phase === "lobby") players = [...all].sort((a, b) => (s.players.get(a.id)!.joinedAt - s.players.get(b.id)!.joinedAt));
  else if (s.phase === "leaderboard") players = all.slice(0, 5);
  else if (s.phase === "ended") players = isHost ? all : all.slice(0, 5);
  else if (isHost) players = all; // host sees who answered
  return {
    pin: s.pin,
    title: s.title,
    subjectId: s.subjectId,
    phase: s.phase,
    host: s.host,
    isHost,
    playerCount: s.players.size,
    players,
    index: s.index,
    total: s.questions.length,
    timeSec: s.timeSec,
    question: q && s.phase !== "ended" ? toPublicQ(q) : null,
    endsAt: s.phase === "question" ? s.endsAt : null,
    answeredCount: s.index >= 0 ? [...s.players.values()].filter((p) => p.answers.has(s.index)).length : 0,
    me:
      mine && myRow
        ? {
            id: mine.id,
            nickname: mine.nickname,
            score: mine.score,
            rank: myRow.rank,
            streak: mine.streak,
            correct: mine.correct,
            answer: myAnswer?.optionId ?? null,
            lastCorrect: revealed && s.index >= 0 ? (myAnswer?.correct ?? false) : null,
            lastPoints: revealed ? (myAnswer?.points ?? 0) : 0,
          }
        : null,
    reveal: q && revealed && s.phase !== "ended" ? { correct: q.correctAnswer, counts, explanation: q.explanation } : null,
    podium: s.phase === "ended" ? all.slice(0, 3) : [],
    serverNow: Date.now(),
  };
}

function toPublicQ(q: Question) {
  return { id: q.id, type: q.type, stem: q.stem, options: q.options, topic: q.topic, difficultyLabel: q.difficultyLabel };
}

function push(s: Session) {
  for (const id of new Set([s.host.id, ...s.players.keys()])) emitToUser(id, "lq.state", stateFor(s, id));
}

function clearTimer(s: Session) {
  if (s.timer) clearTimeout(s.timer);
  s.timer = null;
}

export async function createSession(hostId: string, p: LiveQuizCreatePayload) {
  const host = await db.query.users.findFirst({ where: eq(schema.users.id, hostId) });
  if (!host || host.role === "bot") throw new HttpError(401, "unauthorized");
  const conds = [eq(schema.questions.subjectId, p.subjectId), eq(schema.questions.status, "approved"), ne(schema.questions.origin, "ai"), sql`${schema.questions.reportCount} < 3`];
  if (p.topic) conds.push(eq(schema.questions.topic, p.topic));
  const rows = await db.select().from(schema.questions).where(and(...conds)).orderBy(sql`random()`).limit(p.count);
  if (rows.length < Math.min(5, p.count)) throw new HttpError(409, "not_enough_questions", { available: rows.length });
  // Easy → hard, like duels.
  rows.sort((a, b) => a.difficultyRating - b.difficultyRating);
  // One open session per host: a new one replaces the old.
  const old = byHost.get(hostId);
  if (old) endSession(sessions.get(old), true);
  const pin = newPin();
  const s: Session = {
    pin,
    title: p.title?.trim() || `${SUBJECT_TITLE[p.subjectId] ?? p.subjectId}${p.topic ? ` · ${p.topic}` : ""}`,
    subjectId: p.subjectId,
    host: { id: host.id, username: host.username, name: host.name, avatarColor: host.avatarColor },
    questions: rows.map(toFull),
    timeSec: p.timeSec,
    phase: "lobby",
    index: -1,
    shownAt: 0,
    endsAt: null,
    players: new Map(),
    kicked: new Set(),
    timer: null,
    createdAt: Date.now(),
    endedAt: null,
  };
  sessions.set(pin, s);
  byHost.set(hostId, pin);
  return stateFor(s, hostId);
}

export async function joinSession(pin: string, userId: string, nicknameRaw: string) {
  const s = getSession(pin);
  if (!s || s.phase === "ended") throw new HttpError(404, "not_found");
  if (userId === s.host.id) throw new HttpError(409, "host_cannot_play");
  if (s.kicked.has(userId)) throw new HttpError(403, "kicked");
  const existing = s.players.get(userId);
  if (existing) return stateFor(s, userId); // refresh / second tab
  if (s.phase !== "lobby") throw new HttpError(409, "already_started");
  if (s.players.size >= MAX_PLAYERS) throw new HttpError(409, "full", { max: MAX_PLAYERS });
  const user = await db.query.users.findFirst({ where: eq(schema.users.id, userId) });
  if (!user) throw new HttpError(401, "unauthorized");
  let nickname = cleanNickname(nicknameRaw || user.name);
  const taken = new Set([...s.players.values()].map((p) => p.nickname.toLowerCase()));
  for (let n = 2; taken.has(nickname.toLowerCase()); n++) nickname = `${nickname.replace(/ \d+$/, "").slice(0, 17)} ${n}`;
  s.players.set(userId, { id: userId, nickname, avatarColor: user.avatarColor, score: 0, streak: 0, correct: 0, joinedAt: Date.now(), answers: new Map() });
  push(s);
  return stateFor(s, userId);
}

export function leaveSession(pin: string, userId: string) {
  const s = getSession(pin);
  if (!s || !s.players.has(userId)) return;
  // Leaving after the start keeps the score on the board (Kahoot does the same); in the lobby it frees the name.
  if (s.phase === "lobby") {
    s.players.delete(userId);
    push(s);
  }
}

function showQuestion(s: Session) {
  clearTimer(s);
  s.index += 1;
  s.phase = "question";
  s.shownAt = Date.now();
  s.endsAt = s.shownAt + s.timeSec * 1000;
  s.timer = setTimeout(() => closeQuestion(s), s.timeSec * 1000 + GRACE_MS);
  push(s);
}

function closeQuestion(s: Session) {
  if (s.phase !== "question") return;
  clearTimer(s);
  // Nobody-answered streaks reset.
  for (const p of s.players.values()) if (!p.answers.has(s.index)) p.streak = 0;
  s.phase = "reveal";
  s.endsAt = null;
  push(s);
}

export function answer(pin: string, userId: string, index: number, optionId: string) {
  const s = getSession(pin);
  if (!s || s.phase !== "question" || index !== s.index) return;
  const p = s.players.get(userId);
  if (!p || p.answers.has(index)) return;
  const q = s.questions[index];
  if (!q.options.some((o) => o.id === optionId)) return;
  const ms = Date.now() - s.shownAt;
  if (ms > s.timeSec * 1000 + GRACE_MS) return;
  const correct = q.correctAnswer.includes(optionId);
  let points = 0;
  if (correct) {
    p.streak += 1;
    p.correct += 1;
    const t = Math.min(1, ms / (s.timeSec * 1000));
    points = Math.round(1000 * (1 - t / 2)) + Math.min(500, 100 * (p.streak - 1));
  } else {
    p.streak = 0;
  }
  p.score += points;
  p.answers.set(index, { optionId, ms, points, correct });
  // Everyone answered → close early.
  if ([...s.players.values()].every((x) => x.answers.has(index))) return closeQuestion(s);
  push(s);
}

export function hostAction(pin: string, userId: string, action: LiveQuizHostAction, playerId?: string) {
  const s = getSession(pin);
  if (!s || s.host.id !== userId) return;
  switch (action) {
    case "start":
      if (s.phase === "lobby" && s.players.size > 0) showQuestion(s);
      return;
    case "next":
      if (s.phase === "question") return closeQuestion(s); // skip the rest of the timer
      if (s.phase === "reveal") {
        if (s.index >= s.questions.length - 1) return void endSession(s);
        s.phase = "leaderboard";
        return push(s);
      }
      if (s.phase === "leaderboard") return showQuestion(s);
      return;
    case "end":
      return void endSession(s);
    case "kick": {
      if (!playerId || !s.players.has(playerId)) return;
      s.players.delete(playerId);
      s.kicked.add(playerId);
      emitToUser(playerId, "lq.kicked", { pin: s.pin });
      return push(s);
    }
  }
}

async function endSession(s: Session | undefined, silent = false) {
  if (!s || s.phase === "ended") return;
  clearTimer(s);
  s.phase = "ended";
  s.endsAt = null;
  s.endedAt = Date.now();
  if (byHost.get(s.host.id) === s.pin) byHost.delete(s.host.id);
  if (!silent) push(s);
  else for (const id of s.players.keys()) emitToUser(id, "lq.kicked", { pin: s.pin });
  const board = ranked(s);
  if (board.length && s.index >= 0) {
    await db
      .insert(schema.liveQuizzes)
      .values({
        pin: s.pin,
        hostId: s.host.id,
        title: s.title,
        subjectId: s.subjectId,
        questionIds: s.questions.slice(0, s.index + 1).map((q) => q.id),
        players: board.map((r) => ({ userId: r.id, nickname: r.nickname, score: r.score, rank: r.rank, correct: r.correct })),
        createdAt: new Date(s.createdAt),
      })
      .catch((e) => console.error("live quiz save", e));
  }
}

/** Sessions where I am the host or a player (for the "rejoin" banner). */
export function mySessions(userId: string) {
  return [...sessions.values()].filter((s) => s.phase !== "ended" && (s.host.id === userId || s.players.has(userId))).map((s) => stateFor(s, userId));
}

export async function history(hostId: string) {
  const rows = await db.query.liveQuizzes.findMany({ where: eq(schema.liveQuizzes.hostId, hostId), orderBy: (t, { desc }) => [desc(t.endedAt)], limit: 30 });
  return rows.map((r) => ({ id: r.id, title: r.title, subjectId: r.subjectId, questions: r.questionIds.length, players: r.players, endedAt: r.endedAt.getTime() }));
}

setInterval(() => {
  const now = Date.now();
  for (const [pin, s] of sessions) {
    const expired = (s.endedAt && now - s.endedAt > ENDED_TTL_MS) || now - s.createdAt > MAX_LIFETIME_MS;
    if (!expired) continue;
    if (s.phase !== "ended") void endSession(s, true);
    clearTimer(s);
    sessions.delete(pin);
    if (byHost.get(s.host.id) === pin) byHost.delete(s.host.id);
  }
}, 60_000).unref();
