"use client";

/**
 * Teacher-run class duels: the teacher pairs two students (or everyone by rating) and watches the live scores.
 * Real mode: REST /classes/:id/matches (+ the students' duel page sends `classduel.ready`). Mock mode: pairs live in
 * memory and their progress is simulated from the time they were created, so the watch panel moves like the real one.
 */
import { useQuery } from "@tanstack/react-query";
import { USE_BACKEND } from "@/lib/backend";
import { getQueryClient } from "@/lib/query-client";
import { MODE_CONFIG, type DuelMode } from "@/lib/types/domain";
import type { ClassMatchCreatePayload, ClassMatchInfo, ClassMatchSide, ClassStudent } from "@/lib/types/events";
import { cancelClassMatchServer, createClassMatchesServer, useClassMatchesServer } from "./teacher-server";

const KEY = (classId: string) => ["classes", "matches", classId] as const;

interface MockMatch {
  id: string;
  classId: string;
  className: string;
  subjectId: string;
  mode: DuelMode;
  a: ClassStudent;
  b: ClassStudent;
  createdAt: number;
  cancelled: boolean;
}
const mock: MockMatch[] = [];

const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
/** Pending 4 s → live (one question every ~4 s per student, skill from rating) → finished. */
function simulate(m: MockMatch, now: number): ClassMatchInfo {
  const total = MODE_CONFIG[m.mode].questions;
  const t = (now - m.createdAt) / 1000;
  const startAt = 4;
  const per = 4;
  const live = !m.cancelled && t >= startAt;
  const asked = live ? Math.min(total, Math.floor((t - startAt) / per)) : 0;
  const finished = live && asked >= total;
  const side = (s: ClassStudent, salt: string): ClassMatchSide => {
    const p = Math.min(0.92, Math.max(0.35, (s.rating - 900) / 900));
    let score = 0;
    for (let i = 0; i < asked; i++) if ((hash(`${m.id}${salt}${i}`) % 100) / 100 < p) score += m.mode === "bullet" ? 100 + (hash(`${salt}${i}`) % 50) : 1;
    return { user: s.user, ready: !live && !m.cancelled && t > 1.5, score: live ? score : null, index: live ? Math.min(asked, total - 1) : null, done: finished };
  };
  const a = side(m.a, "a");
  const b = side(m.b, "b");
  return {
    id: m.id,
    classId: m.classId,
    className: m.className,
    subjectId: m.subjectId,
    mode: m.mode,
    rated: false,
    status: m.cancelled ? "cancelled" : finished ? "finished" : live ? "live" : "pending",
    a,
    b,
    duelId: null,
    totalQuestions: total,
    winnerId: finished ? ((a.score ?? 0) === (b.score ?? 0) ? null : (a.score ?? 0) > (b.score ?? 0) ? a.user.id : b.user.id) : null,
    createdAt: m.createdAt,
    expiresAt: m.createdAt + 10 * 60_000,
  };
}

function useClassMatchesMock(classId: string | undefined): ClassMatchInfo[] | undefined {
  return useQuery({
    queryKey: KEY(classId ?? ""),
    queryFn: () => {
      const now = Date.now();
      return mock.filter((m) => m.classId === classId).map((m) => simulate(m, now)).sort((x, y) => y.createdAt - x.createdAt);
    },
    enabled: !!classId,
    refetchInterval: 2000,
  }).data;
}

export const useClassMatches: (classId: string | undefined) => ClassMatchInfo[] | undefined = USE_BACKEND ? useClassMatchesServer : useClassMatchesMock;

/**
 * Teacher creates pairs. Mock mode needs the class's students (from useClassStudents) to pair them.
 */
export async function createClassMatches(
  cls: { id: string; name: string; subjectId: string },
  p: ClassMatchCreatePayload,
  students: ClassStudent[],
): Promise<ClassMatchInfo[]> {
  if (USE_BACKEND) return createClassMatchesServer(cls.id, p);
  const now = Date.now();
  const busy = new Set(mock.filter((m) => m.classId === cls.id && ["pending", "live"].includes(simulate(m, now).status)).flatMap((m) => [m.a.user.id, m.b.user.id]));
  const byId = new Map(students.map((s) => [s.user.id, s]));
  let pairs: [ClassStudent, ClassStudent][] = [];
  if (p.auto) {
    const free = students.filter((s) => !busy.has(s.user.id)).sort((x, y) => y.rating - x.rating);
    for (let i = 0; i + 1 < free.length; i += 2) pairs.push([free[i], free[i + 1]]);
  } else {
    pairs = (p.pairs ?? []).map((x) => [byId.get(x.a)!, byId.get(x.b)!]).filter(([a, b]) => a && b && a !== b) as [ClassStudent, ClassStudent][];
  }
  if (!pairs.length) throw new Error("no_pairs");
  if (pairs.some(([a, b]) => busy.has(a.user.id) || busy.has(b.user.id))) throw new Error("student_busy");
  const made = pairs.map(([a, b], i): MockMatch => ({
    id: `cm-${now.toString(36)}-${i}`,
    classId: cls.id,
    className: cls.name,
    subjectId: p.subjectId ?? cls.subjectId,
    mode: p.mode,
    a,
    b,
    createdAt: now,
    cancelled: false,
  }));
  mock.push(...made);
  void getQueryClient().invalidateQueries({ queryKey: KEY(cls.id) });
  return made.map((m) => simulate(m, now));
}

export async function cancelClassMatch(classId: string, matchId: string) {
  if (USE_BACKEND) return cancelClassMatchServer(classId, matchId);
  const m = mock.find((x) => x.id === matchId);
  if (m) m.cancelled = true;
  void getQueryClient().invalidateQueries({ queryKey: KEY(classId) });
}

/** Uzbek text for mock-mode errors (real mode uses teacherErrorText). */
export const mockMatchError = (e: unknown) =>
  e instanceof Error && e.message === "no_pairs" ? "Juftlash uchun kamida 2 ta bo‘sh o‘quvchi kerak" : e instanceof Error && e.message === "student_busy" ? "O‘quvchilardan biri boshqa duelga tayinlangan" : null;
