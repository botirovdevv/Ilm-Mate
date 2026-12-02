import type { DuelRecord } from "@/lib/realtime/duel-records";
import type { DuelMode, Question } from "@/lib/types/domain";
import type { ChatChallenge } from "@/lib/types/events";
import { QUESTIONS_BY_SUBJECT } from "@/mocks/questions";
import { rng, int, pick } from "./rng";
import { USERS, ME_ID, type MockUser } from "./users";

const r = rng(7);
const me = USERS[0];
const others = USERS.slice(1);
const DAY = 86_400_000;
export const NOW = Date.UTC(2026, 11, 1, 15, 0, 0); // fixed "now" keeps SSR and client identical

// ---------- Friends ----------
export type FriendStatus = "accepted" | "incoming" | "outgoing" | "blocked";
export interface Friendship { userId: string; status: FriendStatus; since: number; h2h: { w: number; l: number; d: number } }

export const SEED_FRIENDSHIPS: Friendship[] = [
  ...others.slice(0, 12).map((u) => ({ userId: u.id, status: "accepted" as const, since: NOW - int(r, 5, 80) * DAY, h2h: { w: int(r, 0, 9), l: int(r, 0, 8), d: int(r, 0, 2) } })),
  ...others.slice(12, 15).map((u) => ({ userId: u.id, status: "incoming" as const, since: NOW - int(r, 1, 3) * DAY, h2h: { w: 0, l: 0, d: 0 } })),
  { userId: others[15].id, status: "outgoing", since: NOW - DAY, h2h: { w: 0, l: 0, d: 0 } },
];

export interface FeedItem { id: string; userId: string; kind: "title" | "league" | "streak" | "tournament" | "badge"; text: string; at: number; likes: number }
export const FEED: FeedItem[] = [
  { id: "f1", userId: "u2", kind: "title", text: "Matematikada «Ekspert» unvoniga erishdi", at: NOW - 2 * 3600_000, likes: 12 },
  { id: "f2", userId: "u1", kind: "league", text: "Safir ligasiga ko‘tarildi", at: NOW - 5 * 3600_000, likes: 8 },
  { id: "f3", userId: "u4", kind: "streak", text: "30 kunlik streakni yakunladi", at: NOW - DAY, likes: 21 },
  { id: "f4", userId: "u3", kind: "tournament", text: "«Shanba Arenasi — Fizika» turnirida 2-o‘rin", at: NOW - 2 * DAY, likes: 15 },
  { id: "f5", userId: "u6", kind: "badge", text: "«Revanshchi» nishonini oldi", at: NOW - 3 * DAY, likes: 4 },
];

// ---------- Messages ----------
/** `challenge` (real backend only): the `/d/:code` link a duel_invite carries. */
export interface Message { id: string; from: string; text: string; at: number; kind?: "text" | "duel_invite" | "question"; challenge?: ChatChallenge }
export interface Thread { userId: string; messages: Message[]; unread: number }
export const SEED_THREADS: Thread[] = [
  { userId: "u1", unread: 2, messages: [
    { id: "m1", from: "u1", text: "Salom! Bugun kechqurun matematikadan Blitz o‘ynaymizmi?", at: NOW - 50 * 60_000 },
    { id: "m2", from: ME_ID, text: "Ha, 21:00 da bo‘ladi. Logarifmlarni takrorlab olay.", at: NOW - 45 * 60_000 },
    { id: "m3", from: "u1", text: "Kelishdik. Revansh tayyorla 😄", at: NOW - 12 * 60_000 },
    { id: "m4", from: "u1", text: "Duelga taklif: Matematika · Blitz", at: NOW - 10 * 60_000, kind: "duel_invite" },
  ] },
  { userId: "u2", unread: 1, messages: [
    { id: "m5", from: "u2", text: "Review’dagi 4-savolni qanday yechding? Men ishorani adashtirdim.", at: NOW - 3 * 3600_000 },
  ] },
  { userId: "u4", unread: 0, messages: [
    { id: "m6", from: ME_ID, text: "Ustoz, ertangi room nechada?", at: NOW - DAY },
    { id: "m7", from: "u4", text: "19:00 da, «DTM matematika — kechki fokus».", at: NOW - DAY + 600_000 },
  ] },
  { userId: "u3", unread: 0, messages: [{ id: "m8", from: "u3", text: "Fizika notebookimni senga ham ochdim.", at: NOW - 2 * DAY }] },
];

// ---------- Duel history (full records so Review works) ----------
function makeRecord(i: number, opp: MockUser, subjectId: string, mode: DuelMode, daysAgo: number): DuelRecord {
  const pool = QUESTIONS_BY_SUBJECT[subjectId];
  const qs = [...pool].sort((a, b) => a.difficultyRating - b.difficultyRating).slice(0, 7);
  let myScore = 0, opScore = 0, myTime = 0, opTime = 0;
  const questions = qs.map((q) => {
    const myOk = r() < 0.62, opOk = r() < 0.58;
    const wrong = q.options.find((o) => o.id !== q.correctAnswer[0])!.id;
    const mt = int(r, 6000, 42000), ot = int(r, 6000, 42000);
    myScore += myOk ? 1 : 0; opScore += opOk ? 1 : 0;
    myTime += myOk ? mt : 0; opTime += opOk ? ot : 0;
    return {
      question: q,
      me: { answer: [myOk ? q.correctAnswer[0] : wrong], isCorrect: myOk, timeMs: mt, confident: false, points: myOk ? 1 : 0 },
      opponent: { answer: [opOk ? q.correctAnswer[0] : wrong], isCorrect: opOk, timeMs: ot, confident: false, points: opOk ? 1 : 0 },
    };
  });
  const outcome = myScore > opScore ? "win" : myScore < opScore ? "loss" : "draw";
  const delta = outcome === "win" ? int(r, 6, 16) : outcome === "loss" ? -int(r, 6, 14) : int(r, -3, 3);
  const before = me.ratings[subjectId].rating - delta;
  return {
    duelId: `seed-${i}`,
    mode,
    subjectId,
    rated: true,
    me: { id: me.id, username: me.username, name: "Aziz", avatarColor: me.avatarColor, rating: before, rd: 95 },
    opponent: { id: opp.id, username: opp.username, name: opp.name.split(" ")[0], avatarColor: opp.avatarColor, rating: opp.ratings[subjectId].rating, rd: 80, region: opp.region },
    questions,
    end: { duelId: `seed-${i}`, outcome, reason: "completed", score: { me: myScore, opponent: opScore }, totalTimeMs: { me: myTime, opponent: opTime }, rating: { before, after: before + delta, delta }, xp: 10 + (outcome === "win" ? 10 : 0) },
    finishedAt: NOW - daysAgo * DAY - int(r, 0, 20) * 3600_000,
  };
}

export const SEED_DUELS: DuelRecord[] = Array.from({ length: 16 }, (_, i) =>
  makeRecord(i + 1, others[i % 10], pick(r, ["math", "math", "math", "uzlang", "physics"]), pick(r, ["blitz", "blitz", "bullet", "rapid"] as const), i * 0.6),
);

// ---------- Daily (async) duels ----------
export interface DailyDuel { id: string; opponentId: string; subjectId: string; turn: "me" | "opponent" | "done"; myScore: number | null; oppScore: number | null; deadline: number; result?: "win" | "loss" | "draw" }
export const SEED_DAILY: DailyDuel[] = [
  { id: "dd1", opponentId: "u5", subjectId: "math", turn: "me", myScore: null, oppScore: 7, deadline: NOW + 9 * 3600_000 },
  { id: "dd2", opponentId: "u7", subjectId: "uzlang", turn: "me", myScore: null, oppScore: 6, deadline: NOW + 20 * 3600_000 },
  { id: "dd3", opponentId: "u1", subjectId: "physics", turn: "opponent", myScore: 8, oppScore: null, deadline: NOW + 14 * 3600_000 },
  { id: "dd4", opponentId: "u8", subjectId: "math", turn: "done", myScore: 7, oppScore: 5, deadline: NOW - DAY, result: "win" },
  { id: "dd5", opponentId: "u9", subjectId: "history", turn: "done", myScore: 4, oppScore: 6, deadline: NOW - 2 * DAY, result: "loss" },
];

// ---------- Notebooks ----------
/** `text` = extracted text (mock mode only); `error` = why extraction failed. Real mode adds "docx". */
export interface Source { id: string; name: string; kind: "pdf" | "docx" | "youtube" | "web" | "text" | "image"; pages: number; status: "ready" | "processing" | "error"; included: boolean; text?: string; error?: string }
/** Real mode carries the full `questions` (AI-made ones are not in the local bank) and `level`. */
export interface GeneratedQuiz { id: string; title: string; questionIds: string[]; createdAt: number; questions?: Question[]; level?: "easy" | "medium" | "hard" | null; source?: "ai" | "bank" | "mixed" }
export interface Notebook { id: string; title: string; subjectId: string; color: string; visibility: "private" | "friends" | "public"; ownerId: string; sources: Source[]; quizzes: GeneratedQuiz[]; updatedAt: number; collaborators: string[]; ownerName?: string }

export const SEED_NOTEBOOKS: Notebook[] = [
  { id: "nb1", title: "Algebra — DTM 2027", subjectId: "math", color: "#79c04a", visibility: "private", ownerId: ME_ID, updatedAt: NOW - 3 * 3600_000, collaborators: ["u1"],
    sources: [
      { id: "s1", name: "Algebra 9-sinf darsligi.pdf", kind: "pdf", pages: 212, status: "ready", included: true },
      { id: "s2", name: "Logarifmlar konspekti.pdf", kind: "pdf", pages: 14, status: "ready", included: true },
      { id: "s3", name: "YouTube: Viyet teoremasi — 18 daqiqa", kind: "youtube", pages: 0, status: "ready", included: false },
    ],
    quizzes: [{ id: "gq1", title: "Kvadrat tenglamalar · 7 savol", questionIds: ["m1", "m4", "m6", "m7", "m9", "m3", "m10"], createdAt: NOW - DAY }] },
  { id: "nb2", title: "Fizika: Mexanika", subjectId: "physics", color: "#6aa6ff", visibility: "friends", ownerId: ME_ID, updatedAt: NOW - 2 * DAY, collaborators: [],
    sources: [{ id: "s4", name: "Mexanika formulalari.pdf", kind: "pdf", pages: 6, status: "ready", included: true }], quizzes: [] },
  { id: "nb3", title: "Temuriylar davri", subjectId: "history", color: "#c58af9", visibility: "public", ownerId: "u3", updatedAt: NOW - 5 * DAY, collaborators: [ME_ID],
    sources: [{ id: "s5", name: "Tarix 7-sinf, 3-bob.pdf", kind: "pdf", pages: 38, status: "ready", included: true }], quizzes: [] },
];

// ---------- Rooms ----------
export type RoomType = "focus" | "lesson" | "quiz" | "coop" | "free";
export interface Room { code: string; name: string; type: RoomType; subjectId: string; capacity: number; memberIds: string[]; hostId: string; visibility: "open" | "closed"; scheduledAt?: number; communitySlug?: string }
export const SEED_ROOMS: Room[] = [
  { code: "MTH426", name: "DTM matematika — kechki fokus", type: "focus", subjectId: "math", capacity: 10, memberIds: ["u4", "u1", "u3", "u6", "u9", "u11", "u14"], hostId: "u4", visibility: "open", communitySlug: "dtm-matematika" },
  { code: "PHY118", name: "Fizika: mexanika masalalari", type: "lesson", subjectId: "physics", capacity: 8, memberIds: ["u3", "u7", "u12", "u16"], hostId: "u3", visibility: "open" },
  { code: "QUIZ55", name: "Juma kvizi — Ona tili", type: "quiz", subjectId: "uzlang", capacity: 30, memberIds: ["u2", "u5", "u8", "u10", "u13", "u15", "u17", "u18", "u19", "u20", "u21", "u22"], hostId: "u2", visibility: "open" },
  { code: "HIS700", name: "Tarix: Temuriylar — jamoaviy", type: "coop", subjectId: "history", capacity: 12, memberIds: ["u23", "u24", "u25"], hostId: "u23", visibility: "open" },
  { code: "SAT150", name: "SAT Math 1500+ (yopiq)", type: "focus", subjectId: "math", capacity: 6, memberIds: ["u26", "u27"], hostId: "u26", visibility: "closed", scheduledAt: NOW + 5 * 3600_000 },
];

// ---------- Communities ----------
export interface Community { slug: string; name: string; description: string; subjectId: string; region?: string; memberIds: string[]; ownerId: string; visibility: "open" | "closed"; announcements: { id: string; text: string; at: number }[]; events: { id: string; title: string; at: number }[]; rating: number }
export const SEED_COMMUNITIES: Community[] = [
  { slug: "dtm-matematika", name: "DTM Matematika 2027", description: "Har kuni kechki fokus room, haftalik ichki turnir va xatolar tahlili.", subjectId: "math", memberIds: USERS.slice(0, 26).map((u) => u.id), ownerId: "u4", visibility: "open", rating: 1462,
    announcements: [{ id: "a1", text: "Shanba 20:00 — ichki Arena turniri (Blitz, 60 daqiqa).", at: NOW - 6 * 3600_000 }, { id: "a2", text: "Yangi notebook: «Logarifmlar — 50 savol» qo‘shildi.", at: NOW - 2 * DAY }],
    events: [{ id: "e1", title: "Ichki Arena turniri", at: NOW + 3 * DAY }, { id: "e2", title: "Guruh vs guruh: Xorazm IELTS jamoasi bilan", at: NOW + 6 * DAY }] },
  { slug: "xorazm-fizika", name: "Xorazm fiziklari", description: "Olimpiadaga tayyorlanayotgan Xorazm o‘quvchilari.", subjectId: "physics", region: "Xorazm", memberIds: USERS.slice(10, 24).map((u) => u.id), ownerId: "u11", visibility: "open", rating: 1388, announcements: [], events: [] },
  { slug: "11b-sinf", name: "11-B sinf", description: "Sinf ichki duellari va o‘qituvchi topshiriqlari.", subjectId: "uzlang", memberIds: USERS.slice(0, 18).map((u) => u.id), ownerId: "u4", visibility: "closed", rating: 1301, announcements: [], events: [] },
  { slug: "tarix-ixlosmandlari", name: "Tarix ixlosmandlari", description: "O‘zbekiston tarixi bo‘yicha savol-javob va duellar.", subjectId: "history", memberIds: USERS.slice(20, 35).map((u) => u.id), ownerId: "u21", visibility: "open", rating: 1244, announcements: [], events: [] },
];

// ---------- Tournaments ----------
export interface Tournament { id: string; name: string; format: "arena" | "swiss" | "knockout"; subjectId: string; mode: DuelMode; startsAt: number; durationMin: number; status: "upcoming" | "live" | "finished"; playerIds: string[]; organizer: string; prize?: string }
export const SEED_TOURNAMENTS: Tournament[] = [
  { id: "t1", name: "Shanba Arenasi — Matematika", format: "arena", subjectId: "math", mode: "blitz", startsAt: NOW + 3 * DAY + 5 * 3600_000, durationMin: 60, status: "upcoming", playerIds: USERS.slice(1, 29).map((u) => u.id), organizer: "Ilm-Mate" },
  { id: "t2", name: "Ona tili Swiss kubogi", format: "swiss", subjectId: "uzlang", mode: "rapid", startsAt: NOW - 20 * 60_000, durationMin: 90, status: "live", playerIds: USERS.slice(0, 16).map((u) => u.id), organizer: "11-B sinf" },
  { id: "t3", name: "Fizika olimpiadasi — saralash", format: "knockout", subjectId: "physics", mode: "blitz", startsAt: NOW - 4 * DAY, durationMin: 120, status: "finished", playerIds: USERS.slice(1, 17).map((u) => u.id), organizer: "Xorazm fiziklari" },
];

// ---------- Badges ----------
export interface Badge { id: string; name: string; description: string; rarity: number; earnedAt?: number }
export const BADGES: Badge[] = [
  { id: "first-win", name: "Birinchi g‘alaba", description: "Birinchi rated duelni yuting", rarity: 71, earnedAt: NOW - 70 * DAY },
  { id: "duels-10", name: "10 duel", description: "10 ta duel o‘ynang", rarity: 54, earnedAt: NOW - 60 * DAY },
  { id: "streak-7", name: "7 kunlik streak", description: "7 kun ketma-ket kunlik maqsad", rarity: 33 },
  { id: "giant", name: "Gigant qotili", description: "O‘zingizdan 300 yuqori raqibni yuting", rarity: 6, earnedAt: NOW - 9 * DAY },
  { id: "revenge", name: "Revanshchi", description: "10 ta revansh o‘ynang", rarity: 18, earnedAt: NOW - 4 * DAY },
  { id: "mentor", name: "Ustoz", description: "Review’da 50 ta izoh qoldiring", rarity: 3 },
  { id: "library", name: "Kutubxonachi", description: "Room’da 50 soat", rarity: 4 },
  { id: "night-owl", name: "Tun qushi", description: "00:00–04:00 oralig‘ida duel", rarity: 12, earnedAt: NOW - 20 * DAY },
  { id: "all-subjects", name: "Barcha fanlar", description: "4 ta fandan rated duel", rarity: 9, earnedAt: NOW - 2 * DAY },
  { id: "champion", name: "Turnir g‘olibi", description: "Platforma turnirida 1-o‘rin", rarity: 1 },
];

// ---------- Notifications ----------
export interface Notification {
  id: string;
  kind: "duel_invite" | "daily_turn" | "friend_request" | "friend_accepted" | "rematch_missed" | "duel_result" | "streak" | "league" | "room" | "badge" | "assignment" | "community" | "tournament" | "moderation" | "class_duel";
  text: string;
  href: string;
  at: number;
  read: boolean;
}
export const SEED_NOTIFICATIONS: Notification[] = [
  { id: "n1", kind: "duel_invite", text: "Sardor sizni Matematika · Blitz duelga chaqirdi", href: "/messages?u=u1", at: NOW - 10 * 60_000, read: false },
  { id: "n2", kind: "daily_turn", text: "Kunlik duelda navbat sizda (Otabek bilan)", href: "/daily-duels", at: NOW - 40 * 60_000, read: false },
  { id: "n3", kind: "friend_request", text: "3 ta yangi do‘stlik so‘rovi", href: "/friends?tab=requests", at: NOW - 2 * 3600_000, read: false },
  { id: "n4", kind: "room", text: "«DTM matematika — kechki fokus» 15 daqiqadan keyin boshlanadi", href: "/rooms/MTH426", at: NOW - 3 * 3600_000, read: true },
  { id: "n5", kind: "badge", text: "Yangi nishon: «Barcha fanlar»", href: "/profile/aziz_dtm", at: NOW - 2 * DAY, read: true },
  { id: "n6", kind: "assignment", text: "Nilufar ustoz topshiriq berdi: «Logarifmlar», muddat — juma", href: "/practice", at: NOW - 2 * DAY, read: true },
  { id: "n7", kind: "league", text: "Oltin ligada 4-o‘rindasiz — ko‘tarilishga 3 o‘rin qoldi", href: "/league", at: NOW - 3 * DAY, read: true },
];

// ---------- Mistakes notebook (PRD §8.7) ----------
export interface Mistake { questionId: string; source: "duel" | "test" | "room"; addedAt: number; nextReviewAt: number; step: number; mastered: boolean }
const STEPS = [1, 3, 7, 14, 30];
export const SEED_MISTAKES: Mistake[] = ["m2", "m6", "m8", "m10", "p5", "p8", "u4", "h2", "h5", "m5"].map((id, i) => {
  const step = i % 4;
  return { questionId: id, source: pick(r, ["duel", "duel", "test", "room"] as const), addedAt: NOW - (i + 2) * DAY, nextReviewAt: NOW + (i < 5 ? -1 : STEPS[step]) * DAY, step, mastered: i === 9 };
});
export const REVIEW_STEPS = STEPS;

// ---------- Teacher (PRD §8.8) ----------
export interface SchoolClass { id: string; name: string; code: string; studentIds: string[]; subjectId: string }
export interface Assignment { id: string; classId: string; title: string; topic: string; due: number; questionIds: string[]; doneIds: string[]; maxAttempts?: number; timeLimitSec?: number | null; source?: "bank" | "notebook"; createdAt?: number }
/** Mock: my finished attempt on an assignment (student side). */
export interface MockAttempt { correct: number; total: number; at: number; answers: (string | null)[] }
export const SEED_CLASSES: SchoolClass[] = [
  { id: "c1", name: "11-B sinf", code: "B11X7K", subjectId: "math", studentIds: USERS.slice(0, 22).map((u) => u.id) },
  { id: "c2", name: "10-A sinf", code: "A10P3M", subjectId: "math", studentIds: USERS.slice(20, 36).map((u) => u.id) },
];
export const SEED_ASSIGNMENTS: Assignment[] = [
  { id: "as1", classId: "c1", title: "Logarifmlar", topic: "Logarifmlar", due: NOW + 3 * DAY, questionIds: ["m3", "m10", "m5"], doneIds: USERS.slice(0, 14).map((u) => u.id) },
  { id: "as2", classId: "c1", title: "Kvadrat tenglamalar — takrorlash", topic: "Kvadrat tenglamalar", due: NOW - DAY, questionIds: ["m1", "m4"], doneIds: USERS.slice(0, 19).map((u) => u.id) },
  { id: "as3", classId: "c2", title: "Foizlar", topic: "Foizlar", due: NOW + 6 * DAY, questionIds: ["m2"], doneIds: USERS.slice(20, 25).map((u) => u.id) },
];

// ---------- Moderation (PRD §3.7, §8.11) ----------
export interface Report { id: string; reporterId: string; target: string; targetType: "question" | "user" | "room"; reason: string; at: number; status: "open" | "resolved" | "rejected" }
export const SEED_REPORTS: Report[] = [
  { id: "r1", reporterId: "u5", target: "m8", targetType: "question", reason: "Javob noto‘g‘ri", at: NOW - 2 * 3600_000, status: "open" },
  { id: "r2", reporterId: "u9", target: "u31", targetType: "user", reason: "Firibgarlik (cheat) shubhasi", at: NOW - 5 * 3600_000, status: "open" },
  { id: "r3", reporterId: "u12", target: "h5", targetType: "question", reason: "Savol tushunarsiz", at: NOW - DAY, status: "open" },
  { id: "r4", reporterId: "u2", target: "QUIZ55", targetType: "room", reason: "Spam xabarlar", at: NOW - 2 * DAY, status: "resolved" },
];
export interface PendingQuestion { id: string; stem: string; subjectId: string; topic: string; source: "teacher" | "ai" | "notebook"; authorId: string; at: number }
export const SEED_PENDING: PendingQuestion[] = [
  { id: "pq1", stem: "$\\log_5 125$ ni hisoblang.", subjectId: "math", topic: "Logarifmlar", source: "teacher", authorId: "u4", at: NOW - 3600_000 },
  { id: "pq2", stem: "Erkin tushish tezlanishi taxminan nechaga teng?", subjectId: "physics", topic: "Kinematika", source: "ai", authorId: "system", at: NOW - 4 * 3600_000 },
  { id: "pq3", stem: "«Kitobni» so‘zida nechta qo‘shimcha bor?", subjectId: "uzlang", topic: "Morfologiya", source: "notebook", authorId: "u3", at: NOW - DAY },
];
