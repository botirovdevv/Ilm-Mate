"use client";

/**
 * Staff-side helpers (teacher panel, moderation, admin). Deterministic derivations over the
 * mock DB so values are identical on server and client renders.
 */
import { useDb } from "@/mocks/db/store";
import { allTopics } from "@/mocks/db/content";
import { ME_ID, type MockUser } from "@/mocks/db/users";
import { QUESTIONS_BY_SUBJECT } from "@/mocks/questions";
import type { PendingQuestion } from "@/mocks/db/world";

/** Stable 32-bit string hash (FNV-1a). */
export function hash(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const LAST_ACTIVE = ["hozir", "15 daq. oldin", "1 soat oldin", "3 soat oldin", "kecha", "2 kun oldin", "5 kun oldin", "1 hafta oldin"];

export interface StudentRow {
  user: MockUser;
  rating: number;
  accuracy: number;
  lastActive: string;
  lastActiveRank: number;
  activeThisWeek: boolean;
  weakest: string;
}

/** Per-student stats in the class subject. Accuracy is derived deterministically from rating. */
export function studentRow(user: MockUser, subjectId: string): StudentRow {
  const rating = user.ratings[subjectId]?.rating ?? 1200;
  const h = hash(user.id + subjectId);
  const accuracy = Math.max(35, Math.min(97, Math.round(30 + (rating - 1000) / 14 + (h % 7) - 3)));
  const lastActiveRank = user.online !== "offline" ? 0 : 1 + (h % (LAST_ACTIVE.length - 1));
  const topics = allTopics(subjectId);
  const weakest = topics[(h >>> 4) % topics.length]?.name ?? "—";
  return { user, rating, accuracy, lastActive: LAST_ACTIVE[lastActiveRank], lastActiveRank, activeThisWeek: lastActiveRank < 7, weakest };
}

/** Questions of the subject ranked by share of wrong answers in the class. */
export function hardestQuestions(subjectId: string, classId: string, limit = 5) {
  const pool = QUESTIONS_BY_SUBJECT[subjectId] ?? [];
  return pool
    .map((q) => {
      const base = (q.difficultyRating - 900) / 9;
      const wrong = Math.max(8, Math.min(88, Math.round(base + (hash(q.id + classId) % 18) - 9)));
      return { question: q, wrong };
    })
    .sort((a, b) => b.wrong - a.wrong)
    .slice(0, limit);
}

/** Class-level mastery per topic (seeded around the content tree's mastery value). */
export function classTopicMastery(subjectId: string, classId: string) {
  return allTopics(subjectId).map((t) => ({
    name: t.name,
    section: t.section,
    mastery: Math.max(5, Math.min(98, (t.mastery || 30) + (hash(t.id + classId) % 21) - 10)),
  }));
}

/** Adds a teacher-submitted question to the moderation queue. */
export function submitPending(input: Omit<PendingQuestion, "id" | "at" | "authorId"> & { authorId?: string }) {
  const id = `pq-${Math.random().toString(36).slice(2, 9)}`;
  useDb.getState().set((s) => ({
    pending: [{ id, at: Date.now(), authorId: input.authorId ?? ME_ID, stem: input.stem, subjectId: input.subjectId, topic: input.topic, source: input.source }, ...s.pending],
  }));
  return id;
}

/** RFC 4180-ish CSV cell escaping. */
const cell = (v: string | number) => {
  const s = String(v);
  return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function downloadCsv(filename: string, rows: (string | number)[][]) {
  const csv = "﻿" + rows.map((r) => r.map(cell).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const slug = (s: string) =>
  s.toLowerCase().replace(/[‘’'`]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "sinf";
