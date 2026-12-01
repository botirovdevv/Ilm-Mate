"use client";

/**
 * Teacher classes + assignments (PRD §8.8): teacher role, classes (create / join by code / roster / remove), assignments
 * (bank or notebook quiz, due date, attempts, time limit), taking them, analytics, class leaderboard and classmate
 * duels. Real mode → ./teacher-server.ts (REST); mock mode → the local mock DB below. Picked once at module load
 * (hook order never changes); `lib/api/index.ts` re-exports everything, so screens import from `@/lib/api`.
 */
import { useMemo } from "react";
import { ApiError, USE_BACKEND } from "@/lib/backend";
import { useDb } from "@/mocks/db/store";
import { ME_ID, USERS, userById } from "@/mocks/db/users";
import { allTopics } from "@/mocks/db/content";
import { QUESTIONS_BY_SUBJECT, questionById } from "@/mocks/questions";
import type { Assignment, MockAttempt, SchoolClass } from "@/mocks/db/world";
import type {
  AssignmentCreatePayload,
  AssignmentInfo,
  AttemptResult,
  ClassAnalytics,
  ClassInfo,
  ClassLeaderRow,
  ClassStudent,
  ClassUser,
} from "@/lib/types/events";
import type { DuelMode, Question } from "@/lib/types/domain";
import { useQuery } from "@tanstack/react-query";
import { meQuery } from "./server";
import { hash, hardestQuestions, studentRow } from "./staff";
import * as S from "./teacher-server";

export type { AssignmentInfo, AttemptResult, ClassAnalytics, ClassInfo, ClassLeaderRow, ClassStudent, ClassUser };
export const TEACHER_BACKEND = USE_BACKEND;
export const teacherErrorText = S.teacherErrorText;

const db = () => useDb.getState();
const uid = () => Math.random().toString(36).slice(2, 9);
const percentOf = (c: number, t: number) => (t ? Math.round((c * 100) / t) : 0);
const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : null);

// ---------------------------------------------------------------- mock helpers
function ref(id: string): ClassUser {
  const u = userById(id) ?? (id === ME_ID ? USERS[0] : undefined);
  return u ? { id: u.id, username: u.username, name: u.name, avatarColor: u.avatarColor } : { id, username: "deleted", name: "—", avatarColor: "#888888" };
}
/** Mock classes are "taught" by me on /teacher and by Nilufar (u4) when I see them as a student. */
const MOCK_TEACHER = "u4";
const LAST_ACTIVE_MS = [0, 15 * 60_000, 3_600_000, 3 * 3_600_000, 86_400_000, 2 * 86_400_000, 5 * 86_400_000, 7 * 86_400_000];
const best = (atts: MockAttempt[] | undefined) => (atts?.length ? Math.max(...atts.map((a) => percentOf(a.correct, a.total))) : null);

function mockClassInfo(c: SchoolClass, role: "teacher" | "student", assignments: Assignment[], mine: Record<string, MockAttempt[]>): ClassInfo {
  const list = assignments.filter((a) => a.classId === c.id);
  const open = list.filter((a) => a.due > Date.now());
  return {
    id: c.id,
    name: c.name,
    subjectId: c.subjectId,
    code: c.code,
    teacher: ref(role === "teacher" ? ME_ID : MOCK_TEACHER),
    myRole: role,
    studentCount: c.studentIds.length,
    assignmentCount: list.length,
    todoCount: role === "teacher" ? open.length : open.filter((a) => !mine[a.id]?.length).length,
    createdAt: 0,
  };
}

function mockAssignmentInfo(a: Assignment, c: SchoolClass, role: "teacher" | "student", mine: Record<string, MockAttempt[]>): AssignmentInfo {
  const done = a.doneIds.filter((id) => c.studentIds.includes(id));
  const closed = a.due <= Date.now();
  const my = mine[a.id] ?? [];
  const max = a.maxAttempts ?? 1;
  return {
    id: a.id,
    classId: c.id,
    className: c.name,
    subjectId: c.subjectId,
    title: a.title,
    topic: a.topic,
    source: a.source ?? "bank",
    questionCount: a.questionIds.length,
    dueAt: a.due,
    maxAttempts: max,
    timeLimitSec: a.timeLimitSec ?? null,
    createdAt: a.createdAt ?? a.due - 3 * 86_400_000,
    closed,
    studentCount: c.studentIds.length,
    doneCount: done.length,
    avgScore: done.length ? 55 + (hash(a.id) % 30) : null,
    ...(role === "teacher"
      ? { missing: c.studentIds.filter((id) => !a.doneIds.includes(id)).map(ref) }
      : { my: { attemptsUsed: my.length, best: best(my), inProgress: false, canStart: !closed && my.length < max } }),
  };
}

function mockAttemptResult(a: Assignment, att: MockAttempt, n: number, all: MockAttempt[]): AttemptResult {
  const max = a.maxAttempts ?? 1;
  const attemptsLeft = Math.max(0, max - all.length);
  const revealed = attemptsLeft === 0 || a.due <= Date.now();
  return {
    attemptId: `${a.id}-${n}`,
    assignmentId: a.id,
    number: n,
    correct: att.correct,
    total: att.total,
    percent: percentOf(att.correct, att.total),
    startedAt: att.at,
    finishedAt: att.at,
    reason: "completed",
    revealed,
    best: best(all) ?? 0,
    attemptsLeft,
    items: a.questionIds.map((qid, i) => {
      const q = questionById(qid);
      const answer = att.answers[i] ?? null;
      return {
        index: i,
        questionId: qid,
        stem: q?.stem ?? "",
        topic: q?.topic ?? a.topic,
        options: q?.options ?? [],
        answer: answer ? [answer] : null,
        correct: !!q && !!answer && q.correctAnswer.includes(answer),
        timeMs: 0,
        ...(revealed && q ? { correctAnswer: q.correctAnswer, explanation: q.explanation } : {}),
      };
    }),
  };
}

function mockStudent(id: string, subjectId: string): ClassStudent | null {
  const u = userById(id);
  if (!u) return null;
  const r = studentRow(u, subjectId);
  return {
    user: ref(id),
    joinedAt: 0,
    rating: r.rating,
    accuracy: r.accuracy,
    avgScore: Math.max(20, Math.min(98, r.accuracy + (hash(id) % 11) - 5)),
    completed: 1 + (hash(id + "c") % 3),
    lastActive: Date.now() - LAST_ACTIVE_MS[r.lastActiveRank],
    weakestTopic: r.weakest,
  };
}

// ---------------------------------------------------------------- mock hooks
function useClassesMock(role: "teacher" | "student"): ClassInfo[] {
  const classes = useDb((s) => s.classes);
  const assignments = useDb((s) => s.assignments);
  const mine = useDb((s) => s.myAttempts);
  return useMemo(
    () => (role === "teacher" ? classes : classes.filter((c) => c.studentIds.includes(ME_ID))).map((c) => mockClassInfo(c, role, assignments, mine)),
    [classes, assignments, mine, role],
  );
}
function useAssignmentsMock(classId: string | undefined, role: "teacher" | "student" = "teacher"): AssignmentInfo[] {
  const classes = useDb((s) => s.classes);
  const assignments = useDb((s) => s.assignments);
  const mine = useDb((s) => s.myAttempts);
  return useMemo(() => {
    const c = classes.find((x) => x.id === classId);
    return c ? assignments.filter((a) => a.classId === c.id).map((a) => mockAssignmentInfo(a, c, role, mine)) : [];
  }, [classes, assignments, mine, classId, role]);
}
function useClassStudentsMock(classId: string | undefined): ClassStudent[] {
  const classes = useDb((s) => s.classes);
  return useMemo(() => {
    const c = classes.find((x) => x.id === classId);
    return c ? c.studentIds.map((id) => mockStudent(id, c.subjectId)).filter((x): x is ClassStudent => !!x) : [];
  }, [classes, classId]);
}
function useClassAnalyticsMock(classId: string | undefined): ClassAnalytics | undefined {
  const classes = useDb((s) => s.classes);
  const assignments = useDb((s) => s.assignments);
  return useMemo(() => {
    const c = classes.find((x) => x.id === classId);
    if (!c) return undefined;
    const rows = c.studentIds.map((id) => mockStudent(id, c.subjectId)).filter((x): x is ClassStudent => !!x);
    const mine = assignments.filter((a) => a.classId === c.id);
    const slots = mine.length * c.studentIds.length;
    const done = mine.reduce((s, a) => s + a.doneIds.filter((id) => c.studentIds.includes(id)).length, 0);
    const topics = allTopics(c.subjectId)
      .map((t) => {
        const accuracy = Math.max(5, Math.min(98, (t.mastery || 30) + (hash(t.id + c.id) % 21) - 10));
        const answered = 10 + (hash(t.id) % 40);
        return { topic: t.name, answered, correct: Math.round((answered * accuracy) / 100), accuracy };
      })
      .sort((a, b) => a.accuracy - b.accuracy);
    const bands = new Map<number, number>();
    for (let b = 1000; b <= 1800; b += 100) bands.set(b, 0);
    for (const r of rows) {
      const b = Math.max(1000, Math.min(1800, Math.floor(r.rating / 100) * 100));
      bands.set(b, (bands.get(b) ?? 0) + 1);
    }
    return {
      studentCount: rows.length,
      assignmentCount: mine.length,
      donePct: slots ? percentOf(done, slots) : 0,
      avgScore: avg(rows.map((r) => r.avgScore ?? 0)),
      topics,
      weakTopics: topics.filter((t) => t.accuracy < 60).map((t) => t.topic),
      hardest: hardestQuestions(c.subjectId, c.id).map(({ question, wrong }) => ({ questionId: question.id, stem: question.stem, topic: question.topic, answered: 20, wrongPct: wrong })),
      ratingBands: [...bands].map(([band, count]) => ({ band, count })),
      assignments: mine.map((a) => ({ id: a.id, title: a.title, doneCount: a.doneIds.length, avgScore: 55 + (hash(a.id) % 30) })),
    };
  }, [classes, assignments, classId]);
}
function useClassLeaderboardMock(classId: string | undefined): ClassLeaderRow[] {
  const classes = useDb((s) => s.classes);
  const mine = useDb((s) => s.myAttempts);
  const assignments = useDb((s) => s.assignments);
  return useMemo(() => {
    const c = classes.find((x) => x.id === classId);
    if (!c) return [];
    const myBest = assignments.filter((a) => a.classId === c.id).map((a) => best(mine[a.id])).filter((x): x is number => x !== null);
    const rows = c.studentIds
      .map((id) => {
        const s = mockStudent(id, c.subjectId);
        if (!s) return null;
        const isMe = id === ME_ID;
        const points = isMe ? myBest.reduce((x, y) => x + y, 0) : s.completed * (s.avgScore ?? 0);
        return { user: s.user, points, completed: isMe ? myBest.length : s.completed, avgScore: isMe ? avg(myBest) : s.avgScore, rating: s.rating, weeklyXp: userById(id)?.weeklyXp ?? 0, isMe };
      })
      .filter((x): x is Omit<ClassLeaderRow, "rank"> => !!x)
      .sort((a, b) => b.points - a.points || b.rating - a.rating);
    return rows.map((r, i) => ({ rank: i + 1, ...r }));
  }, [classes, classId, mine, assignments]);
}
function useAssignmentMock(id: string): AssignmentInfo | null | undefined {
  const classes = useDb((s) => s.classes);
  const assignments = useDb((s) => s.assignments);
  const mine = useDb((s) => s.myAttempts);
  return useMemo(() => {
    const a = assignments.find((x) => x.id === id);
    const c = a && classes.find((x) => x.id === a.classId);
    return a && c ? mockAssignmentInfo(a, c, "student", mine) : null;
  }, [classes, assignments, mine, id]);
}
function useMyAttemptsMock(id: string): AttemptResult[] {
  const assignments = useDb((s) => s.assignments);
  const mine = useDb((s) => s.myAttempts);
  return useMemo(() => {
    const a = assignments.find((x) => x.id === id);
    const all = mine[id] ?? [];
    return a ? all.map((att, i) => mockAttemptResult(a, att, i + 1, all)) : [];
  }, [assignments, mine, id]);
}
function useBankQuestionsMock(subjectId: string): Question[] {
  return QUESTIONS_BY_SUBJECT[subjectId] ?? [];
}

// ---------------------------------------------------------------- mock writes
const notFound = () => new ApiError(404, { error: "not_found" });
async function createClassMock(name: string, subjectId: string): Promise<ClassInfo> {
  const c: SchoolClass = { id: uid(), name, code: Math.random().toString(36).slice(2, 8).toUpperCase(), subjectId, studentIds: [] };
  db().set((s) => ({ classes: [...s.classes, c] }));
  return mockClassInfo(c, "teacher", [], {});
}
async function joinClassMock(code: string): Promise<ClassInfo> {
  const c = db().classes.find((x) => x.code === code.trim().toUpperCase());
  if (!c) throw notFound();
  db().set((s) => ({ classes: s.classes.map((x) => (x.id === c.id && !x.studentIds.includes(ME_ID) ? { ...x, studentIds: [ME_ID, ...x.studentIds] } : x)) }));
  return mockClassInfo({ ...c, studentIds: [ME_ID, ...c.studentIds.filter((x) => x !== ME_ID)] }, "student", db().assignments, db().myAttempts);
}
async function leaveClassMock(id: string) {
  db().set((s) => ({ classes: s.classes.map((x) => (x.id === id ? { ...x, studentIds: x.studentIds.filter((u) => u !== ME_ID) } : x)) }));
}
async function deleteClassMock(id: string) {
  db().set((s) => ({ classes: s.classes.filter((x) => x.id !== id), assignments: s.assignments.filter((a) => a.classId !== id) }));
}
async function removeStudentMock(classId: string, userId: string) {
  db().set((s) => ({ classes: s.classes.map((x) => (x.id === classId ? { ...x, studentIds: x.studentIds.filter((u) => u !== userId) } : x)) }));
}
async function createAssignmentMock(classId: string, p: AssignmentCreatePayload): Promise<AssignmentInfo> {
  let questionIds = p.questionIds ?? [];
  let topic = p.topic ?? "";
  if (p.notebookQuizId) {
    const quiz = db().notebooks.flatMap((n) => n.quizzes).find((q) => q.id === p.notebookQuizId);
    if (!quiz) throw new ApiError(404, { error: "quiz_not_found" });
    questionIds = quiz.questionIds;
    topic ||= quiz.title;
  }
  const a: Assignment = {
    id: uid(),
    classId,
    title: p.title,
    topic: topic || questionById(questionIds[0])?.topic || "",
    due: p.dueAt,
    questionIds,
    doneIds: [],
    maxAttempts: p.maxAttempts ?? 1,
    timeLimitSec: p.timeLimitSec ?? null,
    source: p.notebookQuizId ? "notebook" : "bank",
    createdAt: Date.now(),
  };
  db().set((s) => ({ assignments: [a, ...s.assignments] }));
  const c = db().classes.find((x) => x.id === classId)!;
  return mockAssignmentInfo(a, c, "teacher", {});
}
async function deleteAssignmentMock(id: string) {
  db().set((s) => ({ assignments: s.assignments.filter((a) => a.id !== id) }));
}
async function challengeClassmateMock() {
  return { code: "" };
}

/** Mock: the questions of an assignment (the mock page runs them locally with QuizRunner). */
export function mockAssignmentQuestions(id: string): Question[] {
  const a = db().assignments.find((x) => x.id === id);
  return (a?.questionIds ?? []).map((q) => questionById(q)).filter((q): q is Question => !!q);
}
/** Mock: stores a finished local attempt and marks me done. */
export function finishMockAttempt(id: string, answers: (string | null)[], correct: number) {
  db().set((s) => ({
    myAttempts: { ...s.myAttempts, [id]: [...(s.myAttempts[id] ?? []), { correct, total: answers.length, at: Date.now(), answers }] },
    assignments: s.assignments.map((a) => (a.id === id && !a.doneIds.includes(ME_ID) ? { ...a, doneIds: [...a.doneIds, ME_ID] } : a)),
  }));
}

// ---------------------------------------------------------------- public API (picked once)
const B = USE_BACKEND;
/** Classes I teach (undefined while loading). */
export const useClasses: () => ClassInfo[] | undefined = B ? () => S.useClassesServer("teacher") : () => useClassesMock("teacher");
/** Classes I'm a student in (undefined while loading). */
export const useMyClasses: () => ClassInfo[] | undefined = B ? () => S.useClassesServer("student") : () => useClassesMock("student");
export const useAssignments: (classId: string | undefined, role?: "teacher" | "student") => AssignmentInfo[] = B ? (id) => S.useAssignmentsServer(id) : useAssignmentsMock;
export const useClassStudents: (classId: string | undefined) => ClassStudent[] | undefined = B ? S.useClassStudentsServer : useClassStudentsMock;
export const useClassAnalytics: (classId: string | undefined) => ClassAnalytics | undefined = B ? S.useClassAnalyticsServer : useClassAnalyticsMock;
export const useClassLeaderboard: (classId: string | undefined) => ClassLeaderRow[] | undefined = B ? S.useClassLeaderboardServer : useClassLeaderboardMock;
export const useAssignment: (id: string) => AssignmentInfo | null | undefined = B ? S.useAssignmentServer : useAssignmentMock;
export const useMyAttempts: (id: string) => AttemptResult[] = B ? (id) => S.useMyAttemptsServer(id) : useMyAttemptsMock;
export const useAssignmentResults = S.useAssignmentResultsServer;
export const useBankQuestions: (subjectId: string) => Question[] = B ? S.useBankQuestionsServer : useBankQuestionsMock;

/** Can open the teacher panel: real mode = role teacher / moderator / admin (undefined while /me loads); mock = always. */
export const useCanTeach: () => boolean | undefined = B ? useCanTeachServer : () => true;
function useCanTeachServer() {
  const role = useQuery(meQuery).data?.role;
  return role === undefined ? undefined : role === "teacher" || role === "moderator" || role === "admin";
}
export const enableTeacher: () => Promise<void> = B ? S.enableTeacherServer : async () => {};

export const createClass = B ? S.createClassServer : createClassMock;
export const joinClass = B ? S.joinClassServer : joinClassMock;
export const leaveClass: (id: string) => Promise<unknown> = B ? S.leaveClassServer : leaveClassMock;
export const deleteClass: (id: string) => Promise<unknown> = B ? S.deleteClassServer : deleteClassMock;
export const removeStudent: (classId: string, userId: string) => Promise<unknown> = B ? S.removeStudentServer : removeStudentMock;
export const createAssignment = B ? S.createAssignmentServer : createAssignmentMock;
export const deleteAssignment: (id: string) => Promise<unknown> = B ? S.deleteAssignmentServer : deleteAssignmentMock;
/** Sends a classmate a /d/:code duel link (real mode). Returns the code. */
export const challengeClassmate: (classId: string, opponent: string, mode: DuelMode) => Promise<{ code: string }> = B ? S.challengeClassmateServer : challengeClassmateMock;

export const startAssignment = S.startAssignmentServer;
export const nextAssignmentQuestion = S.nextAssignmentServer;
export const answerAssignment = S.answerAssignmentServer;
export const assignmentFocusLost = S.assignmentFocusLostServer;
