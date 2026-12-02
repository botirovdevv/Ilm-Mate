"use client";

/** Extra mock data helpers for practice, progress, learn and tournaments screens. */
import type { Question } from "@/lib/types/domain";
import { QUESTIONS_BY_SUBJECT, TOURNAMENTS, USERS as ALL_USERS, userById, NOW, type MockUser } from "@/lib/api";
import type { Tournament } from "@/mocks/db/world";
import { DTM_SUBJECTS, SUBJECT_TREE, subjectById, type Topic } from "@/mocks/db/content";
import { rng } from "@/mocks/db/rng";

const DAY = 86_400_000;

export function subjectOfQuestion(questionId: string): string {
  for (const [sid, qs] of Object.entries(QUESTIONS_BY_SUBJECT)) if (qs.some((q) => q.id === questionId)) return sid;
  return "math";
}

export function findTopic(topicId: string | null | undefined) {
  if (!topicId) return undefined;
  for (const s of SUBJECT_TREE)
    for (const sec of s.sections) {
      const topic = sec.topics.find((t) => t.id === topicId);
      if (topic) return { subjectId: s.id, section: sec, topic };
    }
  return undefined;
}

const shuffle = <T,>(arr: T[], seed = Math.random() * 1e9) => {
  const r = rng(Math.floor(seed));
  return [...arr].map((x) => ({ x, k: r() })).sort((a, b) => a.k - b.k).map((o) => o.x);
};

/** Questions for a topic (by name match); falls back to the whole subject. */
export function questionsForTopic(subjectId: string, topicName: string | null, count: number): { questions: Question[]; exact: boolean } {
  const pool = QUESTIONS_BY_SUBJECT[subjectId] ?? [];
  const exact = topicName ? pool.filter((q) => q.topic === topicName) : [];
  const base = exact.length ? exact : pool;
  let picked = shuffle(base);
  if (exact.length && picked.length < count) picked = [...picked, ...shuffle(pool.filter((q) => !exact.includes(q)))];
  return { questions: picked.slice(0, count), exact: exact.length > 0 };
}

/** DTM-style mock: 5 random questions from each subject. */
export function mockExamQuestions(): Question[] {
  return SUBJECT_TREE.filter((s) => DTM_SUBJECTS.includes(s.id)).flatMap((s) => shuffle(QUESTIONS_BY_SUBJECT[s.id] ?? []).slice(0, 5));
}

/** Simple DTM score estimate: weighted 3.1 / 2.1 / 1.1 per block, scaled to the 189 maximum. */
export function predictDtm(perSubject: Record<string, { correct: number; total: number }>) {
  const weights: Record<string, number> = { math: 3.1, physics: 2.1, uzlang: 1.1, history: 1.1 };
  const perQ: Record<string, number> = { math: 30, physics: 30, uzlang: 10, history: 10 };
  let ball = 0;
  for (const [sid, v] of Object.entries(perSubject)) if (perQ[sid]) ball += (v.total ? v.correct / v.total : 0) * perQ[sid] * weights[sid];
  return Math.round(ball * 10) / 10;
}

const dayIndex = (at: number) => Math.floor(at / DAY);

/** One deterministic daily question per subject. */
export function dailyQuestion(subjectId: string, at = NOW): Question {
  const pool = QUESTIONS_BY_SUBJECT[subjectId] ?? [];
  return pool[(dayIndex(at) * 7 + subjectId.length) % pool.length];
}

export function topicsSorted(subjectId?: string) {
  const list = SUBJECT_TREE.filter((s) => !subjectId || s.id === subjectId).flatMap((s) =>
    s.sections.flatMap((sec) => sec.topics.map((t) => ({ ...t, subjectId: s.id, section: sec.name }))),
  );
  return list.sort((a, b) => a.mastery - b.mastery);
}

export function subjectStats(subjectId: string) {
  const topics: Topic[] = subjectById(subjectId).sections.flatMap((s) => s.topics);
  const worked = topics.filter((t) => t.mastery > 0);
  const avg = worked.length ? Math.round(worked.reduce((s, t) => s + t.mastery, 0) / worked.length) : 0;
  return { topics: topics.length, questions: topics.reduce((s, t) => s + t.questions, 0), avg, worked: worked.length };
}

/** The topic a "Davom etish" key should open: weakest started topic, else the first unstarted one. */
export function nextTopic(subjectId: string) {
  const list = topicsSorted(subjectId);
  return list.find((t) => t.mastery > 0 && t.mastery < 80) ?? list.find((t) => t.mastery === 0) ?? list[0];
}

/** Deterministic per-topic accuracy/attempt counts for the topic detail card. */
export function topicActivity(topic: Topic) {
  const r = rng(topic.id.split("").reduce((s, c) => s + c.charCodeAt(0), 0));
  const attempts = topic.mastery === 0 ? 0 : Math.round(8 + r() * 60);
  return { attempts, accuracy: topic.mastery === 0 ? 0 : Math.max(10, Math.min(98, topic.mastery + Math.round((r() - 0.5) * 12))), avgTime: Math.round(18 + r() * 30) };
}

// ---------- Analytics ----------
export function analytics() {
  const r = rng(42);
  const weeks = Array.from({ length: 8 }, (_, i) => {
    const d = new Date(NOW - (7 - i) * 7 * DAY);
    return { label: `${d.getUTCDate()}.${String(d.getUTCMonth() + 1).padStart(2, "0")}`, accuracy: Math.round(48 + i * 2.6 + r() * 7), time: Math.round(34 - i * 1.2 + r() * 4) };
  });
  const days = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(NOW - (13 - i) * DAY);
    return { label: `${d.getUTCDate()}`, duels: Math.floor(r() * 9) + (i > 9 ? 2 : 0) };
  });
  return { weeks, days };
}

// ---------- Tournaments ----------
export interface Standing { user: MockUser; points: number; games: number; streak: number }

export function initialStandings(playerIds: string[], seed: number): Standing[] {
  const r = rng(seed);
  return playerIds
    .map((id) => userById(id))
    .filter((u): u is MockUser => !!u)
    .map((user) => {
      const games = 2 + Math.floor(r() * 5);
      let points = 0;
      for (let g = 0; g < games; g++) points += r() < 0.5 ? 2 : r() < 0.3 ? 1 : 0;
      return { user, points, games, streak: Math.floor(r() * 3) };
    })
    .sort((a, b) => b.points - a.points);
}

/** One simulated arena tick: a few players finish a game. */
export function tickStandings(list: Standing[]): Standing[] {
  const next = list.map((s) => ({ ...s }));
  const n = 2 + Math.floor(Math.random() * 3);
  for (let k = 0; k < n; k++) {
    const s = next[Math.floor(Math.random() * next.length)];
    const roll = Math.random();
    s.games += 1;
    if (roll < 0.5) {
      s.streak += 1;
      s.points += s.streak >= 3 ? 4 : 2; // berserk-style fire bonus doubles points on a streak
    } else if (roll < 0.65) {
      s.points += 1;
      s.streak = 0;
    } else s.streak = 0;
  }
  return next.sort((a, b) => b.points - a.points);
}

export interface Pairing { white: MockUser; black: MockUser; result: "1-0" | "0-1" | "½-½" | null }

export function swissRounds(playerIds: string[], rounds: number, played: number, seed: number): Pairing[][] {
  const r = rng(seed);
  const players = playerIds.map((id) => userById(id)).filter((u): u is MockUser => !!u);
  return Array.from({ length: rounds }, (_, ri) => {
    const order = [...players].map((u) => ({ u, k: r() })).sort((a, b) => a.k - b.k).map((x) => x.u);
    const pairs: Pairing[] = [];
    for (let i = 0; i + 1 < order.length; i += 2) {
      const roll = r();
      pairs.push({ white: order[i], black: order[i + 1], result: ri < played ? (roll < 0.45 ? "1-0" : roll < 0.85 ? "0-1" : "½-½") : null });
    }
    return pairs;
  });
}

export function swissTable(rounds: Pairing[][]) {
  const pts = new Map<string, { user: MockUser; points: number }>();
  for (const round of rounds)
    for (const p of round) {
      for (const u of [p.white, p.black]) if (!pts.has(u.id)) pts.set(u.id, { user: u, points: 0 });
      if (!p.result) continue;
      const w = pts.get(p.white.id)!, b = pts.get(p.black.id)!;
      if (p.result === "1-0") w.points += 1;
      else if (p.result === "0-1") b.points += 1;
      else { w.points += 0.5; b.points += 0.5; }
    }
  return [...pts.values()].sort((a, b) => b.points - a.points);
}

export interface BracketSlot { user: MockUser | null; score: number | null }
export interface BracketMatch { a: BracketSlot; b: BracketSlot; winnerId: string | null }

/** 16-player single-elimination bracket; rounds beyond `playedRounds` stay open. */
export function knockoutBracket(playerIds: string[], seed: number, playedRounds: number): BracketMatch[][] {
  const r = rng(seed);
  const users = playerIds.map((id) => userById(id)).filter((u): u is MockUser => !!u).slice(0, 16);
  let alive: (MockUser | null)[] = Array.from({ length: 16 }, (_, i) => users[i] ?? null);
  const rounds: BracketMatch[][] = [];
  for (let round = 0; round < 4; round++) {
    const matches: BracketMatch[] = [];
    const next: (MockUser | null)[] = [];
    for (let i = 0; i < alive.length; i += 2) {
      const a = alive[i], b = alive[i + 1];
      if (round < playedRounds && a && b) {
        let sa = 2 + Math.floor(r() * 5);
        const sb = 2 + Math.floor(r() * 5);
        if (sa === sb) sa += 1;
        const w = sa > sb ? a : b;
        matches.push({ a: { user: a, score: sa }, b: { user: b, score: sb }, winnerId: w.id });
        next.push(w);
      } else if (round < playedRounds && (a || b)) {
        const w = (a ?? b)!;
        matches.push({ a: { user: a, score: null }, b: { user: b, score: null }, winnerId: w.id });
        next.push(w);
      } else {
        matches.push({ a: { user: a, score: null }, b: { user: b, score: null }, winnerId: null });
        next.push(null);
      }
    }
    rounds.push(matches);
    alive = next;
  }
  return rounds;
}

// ---------- Tournament catalogue (seed + extra demo events) ----------
const HOUR = 3_600_000;
const EXTRA_TOURNAMENTS: Tournament[] = [
  { id: "t4", name: "Tarix Swiss — Temuriylar davri", format: "swiss", subjectId: "history", mode: "rapid", startsAt: NOW + 26 * HOUR, durationMin: 90, status: "upcoming", playerIds: ALL_USERS.slice(10, 32).map((u) => u.id), organizer: "Tarix ixlosmandlari" },
  { id: "t5", name: "DTM Matematika — Olimpiya kubogi", format: "knockout", subjectId: "math", mode: "blitz", startsAt: NOW + 6 * DAY, durationMin: 120, status: "upcoming", playerIds: ALL_USERS.slice(3, 15).map((u) => u.id), organizer: "DTM Matematika 2027", prize: "G‘olibga «Turnir g‘olibi» nishoni va 500 XP" },
  { id: "t6", name: "Kechki Bullet Arena — Fizika", format: "arena", subjectId: "physics", mode: "bullet", startsAt: NOW - 25 * 60_000, durationMin: 45, status: "live", playerIds: ALL_USERS.slice(2, 24).map((u) => u.id), organizer: "Ilm-Mate" },
  { id: "t7", name: "Shanba Arenasi — Ona tili", format: "arena", subjectId: "uzlang", mode: "blitz", startsAt: NOW - 3 * DAY, durationMin: 60, status: "finished", playerIds: ALL_USERS.slice(0, 26).map((u) => u.id), organizer: "Ilm-Mate" },
];

export const ALL_TOURNAMENTS: Tournament[] = [...TOURNAMENTS, ...EXTRA_TOURNAMENTS];
export const tournamentById = (id: string) => ALL_TOURNAMENTS.find((t) => t.id === id);
