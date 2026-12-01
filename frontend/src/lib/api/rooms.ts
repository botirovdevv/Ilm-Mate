"use client";

/** Room / community helpers that sit on top of the shared mock API (lib/api/index.ts). */
import { useSyncExternalStore } from "react";
import { useDb } from "@/mocks/db/store";
import type { RoomType } from "@/mocks/db/world";
import { ME_ID, QUESTIONS_BY_SUBJECT } from "./index";

export const ROOM_TYPES: { value: RoomType; label: string; tone: "brand" | "info" | "opp" | "ok" | "neutral" }[] = [
  { value: "focus", label: "Fokus", tone: "brand" },
  { value: "lesson", label: "Dars", tone: "info" },
  { value: "quiz", label: "Musobaqa", tone: "opp" },
  { value: "coop", label: "Kooperativ", tone: "ok" },
  { value: "free", label: "Erkin", tone: "neutral" },
];
export const roomTypeMeta = (t: RoomType) => ROOM_TYPES.find((x) => x.value === t) ?? ROOM_TYPES[0];

/** True once the persisted mock DB is restored (rooms created locally exist only after that). */
export function useDbHydrated() {
  return useSyncExternalStore(
    (cb) => useDb.persist.onFinishHydration(cb),
    () => useDb.persist.hasHydrated(),
    () => false,
  );
}

/** Minutes already spent in rooms today (mock). */
export const TODAY_ROOM_MINUTES = 34;

export function hashStr(s: string) {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

/** Five questions for a group quiz; falls back to maths when the subject bank is small. */
export function roomQuizQuestions(subjectId: string) {
  const pool = QUESTIONS_BY_SUBJECT[subjectId]?.length >= 5 ? QUESTIONS_BY_SUBJECT[subjectId] : QUESTIONS_BY_SUBJECT.math;
  return pool.slice(0, 5);
}

export const CHAT_LINES = [
  "Kim logarifmlarni tushuntirib bera oladi?",
  "Men 3-masalada qoldim 😅",
  "Pomodoro tugagach 5 daqiqa dam olamiz",
  "Zo‘r, tushundim, rahmat!",
  "Kim bugun DTM testini ishladi?",
  "Doskadagi yechim to‘g‘rimi?",
  "Men hozir formulalarni takrorlayapman",
  "Keyingi mavzu nima?",
  "Kvizni boshlaymizmi? 🔥",
  "Bugun 40 ta savol ishladim",
];

export const GOAL_POOL = [
  "20 ta logarifm masalasi",
  "Kinematika bobini konspekt qilish",
  "DTM varianti — 1-qism",
  "Xatolar daftarini takrorlash",
  "10 ta yangi so‘z va qoida",
  "Temuriylar davri — test",
  "Geometriya: 15 ta masala",
  "Ingliz tili — 2 ta reading",
];

const MONTHS = ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"];
/** Deterministic Tashkent-time date label (same on server and client), e.g. "4-dekabr, 20:00". */
export function fmtDateTime(at: number) {
  const d = new Date(at + 5 * 3600_000);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${d.getUTCDate()}-${MONTHS[d.getUTCMonth()]}, ${hh}:${mm}`;
}

/** Community member ids reflecting whether the signed-in user has joined (seed lists may already include them). */
export function communityMemberIds(memberIds: string[], isMember: boolean) {
  const others = memberIds.filter((id) => id !== ME_ID);
  return isMember ? [ME_ID, ...others] : others;
}
