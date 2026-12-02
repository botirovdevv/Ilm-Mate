// Teacher classes and assignments (PRD §8.8).
// - Teacher role: users.role teacher / moderator / admin; a student switches it on with enableTeacher() (the UI's
//   "O‘qituvchi bo‘lish" button). Only teachers create classes; anyone joins a class with its 6-char code.
// - Assignments snapshot their questions (bank picks or one of the teacher's notebook quizzes) and have a due date,
//   an attempt limit and an optional per-attempt time limit.
// - Attempts are server-authoritative like daily duels (src/daily/daily.ts): one question at a time, the server owns
//   the attempt deadline (min(start + time limit, due date)), records time per answer, scores and closes expired
//   attempts (lazily on reads and in the sweep job). Correct answers are revealed only when the student has no
//   attempts left or the due date has passed.
// - Notifications (`assignment`): new assignment, due soon (job), graded (attempt scored), due-date summary to the teacher.
import { isMinor } from "../social/privacy.js";
import { randomInt } from "node:crypto";
import { and, asc, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { db, schema } from "../db/index.js";
import { config } from "../config.js";
import type { PublicQuestion, Question, DuelMode } from "../contract/domain.js";
import type {
  AssignmentAnswerResponse,
  AssignmentCreatePayload,
  AssignmentInfo,
  AssignmentNextResponse,
  AssignmentStudentResult,
  AttemptResult,
  ChallengeInfo,
  ChatChallenge,
  ClassAnalytics,
  ClassInfo,
  ClassLeaderRow,
  ClassRole,
  ClassStudent,
  ClassUser,
} from "../contract/events.js";
import { HttpError } from "../notebooks/notebooks.js";
import { weekOf } from "../leagues/week.js";
import { challengeInfo, createChallenge } from "../realtime/challenges.js";
import { toFull } from "../realtime/data.js";
import {
  notifyAssignmentClosed,
  notifyAssignmentDueSoon,
  notifyAssignmentGraded,
  notifyAssignmentNew,
  notifyChallengeLink,
} from "../social/notifications.js";

const { classes, classMembers, assignments, assignmentAttempts: attempts, assignmentAnswers: answersT, users } = schema;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type ClassRow = typeof classes.$inferSelect;
type AssignmentRow = typeof assignments.$inferSelect;
type AttemptRow = typeof attempts.$inferSelect;
type UserRow = typeof users.$inferSelect;

export { HttpError };

const TEACHER_ROLES = new Set(["teacher", "moderator", "admin"]);
const MAX_CLASSES = 20;
const MAX_QUESTIONS = 50;
/** Network allowance after an attempt deadline (REST round trip). */
const GRACE_MS = 1500;
const BOARD_MODE = "blitz";
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newCode = () => Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const percentOf = (correct: number, total: number) => (total ? Math.round((correct * 100) / total) : 0);
const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : null);
const isCorrectAnswer = (q: Question, answer: string[] | null) =>
  !!answer && answer.length === q.correctAnswer.length && answer.every((x) => q.correctAnswer.includes(x));
const toPublic = (q: Question): PublicQuestion => ({ id: q.id, type: q.type, stem: q.stem, options: q.options, topic: q.topic, difficultyLabel: q.difficultyLabel });

// ---------------------------------------------------------------- users / access

const userRef = (u: Pick<UserRow, "id" | "username" | "name" | "avatarColor">): ClassUser => ({ id: u.id, username: u.username, name: u.name, avatarColor: u.avatarColor });
export const ghost = (id: string): ClassUser => ({ id, username: "deleted", name: "—", avatarColor: "#888888" });

export async function userRefs(ids: string[]) {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map<string, ClassUser>();
  const rows = await db
    .select({ id: users.id, username: users.username, name: users.name, avatarColor: users.avatarColor })
    .from(users)
    .where(inArray(users.id, unique));
  return new Map(rows.map((r) => [r.id, userRef(r)]));
}

async function mustUser(id: string) {
  const u = await db.query.users.findFirst({ where: eq(users.id, id) });
  if (!u) throw new HttpError(401, "unauthorized");
  return u;
}

export const canTeach = (u: Pick<UserRow, "role">) => TEACHER_ROLES.has(u.role);

async function mustTeacher(userId: string) {
  const u = await mustUser(userId);
  if (!canTeach(u)) throw new HttpError(403, "not_teacher");
  return u;
}

/** A student turns on the teacher role (idempotent). Moderators / admins keep their role; bots can't. */
export async function enableTeacher(userId: string): Promise<{ role: UserRow["role"] }> {
  const u = await mustUser(userId);
  if (u.role === "bot") throw new HttpError(403, "forbidden");
  // Teachers see full answer keys (/teacher/questions): only adults (birth year set, 18+) may switch.
  if (u.role === "student" && isMinor(u)) throw new HttpError(403, "adult_only");
  if (u.role === "student") await db.update(users).set({ role: "teacher" }).where(eq(users.id, userId));
  return { role: u.role === "student" ? "teacher" : u.role };
}

async function findClass(id: string) {
  if (!UUID.test(id)) return undefined;
  return db.query.classes.findFirst({ where: eq(classes.id, id) });
}

export async function memberIds(classId: string) {
  const rows = await db.select({ userId: classMembers.userId }).from(classMembers).where(eq(classMembers.classId, classId));
  return rows.map((r) => r.userId);
}

/** The class + my role in it; 404 for outsiders (the class isn't visible to them). */
export async function access(classId: string, userId: string): Promise<{ cls: ClassRow; role: ClassRole }> {
  const cls = await findClass(classId);
  if (!cls) throw new HttpError(404, "not_found");
  if (cls.teacherId === userId) return { cls, role: "teacher" };
  const m = await db.query.classMembers.findFirst({ where: and(eq(classMembers.classId, classId), eq(classMembers.userId, userId)) });
  if (!m) throw new HttpError(404, "not_found");
  return { cls, role: "student" };
}

export async function teacherAccess(classId: string, userId: string) {
  const a = await access(classId, userId);
  if (a.role !== "teacher") throw new HttpError(403, "forbidden");
  return a.cls;
}

async function assignmentAccess(id: string, userId: string) {
  if (!UUID.test(id)) throw new HttpError(404, "not_found");
  const a = await db.query.assignments.findFirst({ where: eq(assignments.id, id) });
  if (!a) throw new HttpError(404, "not_found");
  const { cls, role } = await access(a.classId, userId);
  return { a, cls, role };
}

// ---------------------------------------------------------------- classes

/** Per-assignment, per-user attempt summary over the given assignments. */
async function attemptStats(assignmentIds: string[]) {
  const out = new Map<string, Map<string, { finished: number; used: number; best: number | null; open: boolean; last: number | null }>>();
  if (!assignmentIds.length) return out;
  const r = await db.execute<{ assignment_id: string; user_id: string; finished: number; used: number; best: number | null; open: boolean; last: string | null }>(sql`
    select assignment_id, user_id,
      count(*) filter (where finished_at is not null)::int as finished,
      count(*)::int as used,
      max(round(correct * 100.0 / greatest(total, 1))) filter (where finished_at is not null)::int as best,
      bool_or(finished_at is null) as open,
      max(started_at)::text as last
    from ${attempts}
    where assignment_id in (${sql.join(assignmentIds.map((id) => sql`${id}::uuid`), sql`, `)})
    group by assignment_id, user_id`);
  for (const x of r.rows) {
    let m = out.get(x.assignment_id);
    if (!m) out.set(x.assignment_id, (m = new Map()));
    m.set(x.user_id, { finished: x.finished, used: x.used, best: x.best, open: x.open, last: x.last ? new Date(x.last).getTime() : null });
  }
  return out;
}

async function classInfos(rows: ClassRow[], viewerId: string): Promise<ClassInfo[]> {
  if (!rows.length) return [];
  const ids = rows.map((c) => c.id);
  const now = new Date();
  const counts = await db
    .select({ classId: classMembers.classId, n: sql<number>`count(*)::int` })
    .from(classMembers)
    .where(inArray(classMembers.classId, ids))
    .groupBy(classMembers.classId);
  const asg = await db.select({ id: assignments.id, classId: assignments.classId, dueAt: assignments.dueAt, maxAttempts: assignments.maxAttempts }).from(assignments).where(inArray(assignments.classId, ids));
  const stats = await attemptStats(asg.map((a) => a.id));
  const teachers = await userRefs(rows.map((c) => c.teacherId));
  return rows.map((c) => {
    const role: ClassRole = c.teacherId === viewerId ? "teacher" : "student";
    const mine = asg.filter((a) => a.classId === c.id);
    const open = mine.filter((a) => a.dueAt > now);
    const todo =
      role === "teacher"
        ? open.length
        : open.filter((a) => {
            const s = stats.get(a.id)?.get(viewerId);
            return !s || s.open || (s.finished === 0 && s.used < a.maxAttempts);
          }).length;
    return {
      id: c.id,
      name: c.name,
      subjectId: c.subjectId,
      code: c.code,
      teacher: teachers.get(c.teacherId) ?? ghost(c.teacherId),
      myRole: role,
      studentCount: counts.find((x) => x.classId === c.id)?.n ?? 0,
      assignmentCount: mine.length,
      todoCount: todo,
      createdAt: c.createdAt.getTime(),
    };
  });
}

export async function classInfo(classId: string, viewerId: string) {
  const { cls } = await access(classId, viewerId);
  return (await classInfos([cls], viewerId))[0];
}

/** Classes I teach and classes I'm a student in (teacher ones first, then newest). */
export async function listClasses(userId: string, scope: "all" | "teacher" | "student"): Promise<ClassInfo[]> {
  const taught = scope === "student" ? [] : await db.select().from(classes).where(eq(classes.teacherId, userId)).orderBy(desc(classes.createdAt));
  const joined =
    scope === "teacher"
      ? []
      : (
          await db
            .select({ c: classes })
            .from(classMembers)
            .innerJoin(classes, eq(classes.id, classMembers.classId))
            .where(eq(classMembers.userId, userId))
            .orderBy(desc(classMembers.joinedAt))
        ).map((r) => r.c);
  return classInfos([...taught, ...joined], userId);
}

export async function createClass(userId: string, p: { name: string; subjectId: string }): Promise<ClassInfo> {
  await mustTeacher(userId);
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(classes).where(eq(classes.teacherId, userId));
  if (n >= MAX_CLASSES) throw new HttpError(429, "too_many_classes");
  for (let i = 0; ; i++) {
    const [row] = await db.insert(classes).values({ code: newCode(), name: p.name, subjectId: p.subjectId, teacherId: userId }).onConflictDoNothing().returning();
    if (row) return (await classInfos([row], userId))[0];
    if (i >= 4) throw new Error("could not allocate a class code");
  }
}

export async function updateClass(classId: string, userId: string, p: { name?: string }) {
  await teacherAccess(classId, userId);
  if (p.name) await db.update(classes).set({ name: p.name }).where(eq(classes.id, classId));
  return classInfo(classId, userId);
}

export async function deleteClass(classId: string, userId: string) {
  await teacherAccess(classId, userId);
  await db.delete(classes).where(eq(classes.id, classId));
}

/** Join with the code (any case). Idempotent. The class's teacher can't join as a student. */
export async function joinClass(userId: string, code: string): Promise<ClassInfo> {
  const cls = await db.query.classes.findFirst({ where: eq(classes.code, code.trim().toUpperCase()) });
  if (!cls) throw new HttpError(404, "not_found");
  if (cls.teacherId === userId) throw new HttpError(409, "own_class");
  const u = await mustUser(userId);
  if (u.role === "bot") throw new HttpError(403, "forbidden");
  await db.insert(classMembers).values({ classId: cls.id, userId }).onConflictDoNothing();
  return (await classInfos([cls], userId))[0];
}

export async function leaveClass(classId: string, userId: string) {
  const { role } = await access(classId, userId);
  if (role === "teacher") throw new HttpError(409, "teacher_cannot_leave");
  await db.delete(classMembers).where(and(eq(classMembers.classId, classId), eq(classMembers.userId, userId)));
}

export async function removeStudent(classId: string, teacherId: string, studentId: string) {
  await teacherAccess(classId, teacherId);
  const del = await db
    .delete(classMembers)
    .where(and(eq(classMembers.classId, classId), eq(classMembers.userId, UUID.test(studentId) ? studentId : "00000000-0000-0000-0000-000000000000")))
    .returning();
  if (!del.length) throw new HttpError(404, "not_member");
}

// ---------------------------------------------------------------- per-student stats

type AnswerRow = { userId: string; assignmentId: string; questionId: string; topic: string; isCorrect: boolean; stem?: string };

/** Answers of finished attempts in the class by the given users. */
async function classAnswers(classId: string, userIds: string[]): Promise<AnswerRow[]> {
  if (!userIds.length) return [];
  return db
    .select({ userId: attempts.userId, assignmentId: attempts.assignmentId, questionId: answersT.questionId, topic: answersT.topic, isCorrect: answersT.isCorrect })
    .from(answersT)
    .innerJoin(attempts, eq(attempts.id, answersT.attemptId))
    .innerJoin(assignments, eq(assignments.id, attempts.assignmentId))
    .where(and(eq(assignments.classId, classId), inArray(attempts.userId, userIds), sql`${attempts.finishedAt} is not null`));
}

function topicStats(rows: AnswerRow[]) {
  const m = new Map<string, { answered: number; correct: number }>();
  for (const r of rows) {
    const t = m.get(r.topic) ?? { answered: 0, correct: 0 };
    t.answered++;
    if (r.isCorrect) t.correct++;
    m.set(r.topic, t);
  }
  return [...m].map(([topic, t]) => ({ topic, ...t, accuracy: percentOf(t.correct, t.answered) })).sort((a, b) => a.accuracy - b.accuracy || b.answered - a.answered);
}

async function ratingsOf(userIds: string[], subjectId: string) {
  if (!userIds.length) return new Map<string, number>();
  const rows = await db
    .select({ userId: schema.ratings.userId, rating: schema.ratings.rating })
    .from(schema.ratings)
    .where(and(inArray(schema.ratings.userId, userIds), eq(schema.ratings.subjectId, subjectId), eq(schema.ratings.mode, BOARD_MODE)));
  return new Map(rows.map((r) => [r.userId, Math.round(r.rating)]));
}

/** Best % per (assignment, user) over finished attempts of the class. */
async function bestScores(classId: string) {
  const asg = await db.select({ id: assignments.id }).from(assignments).where(eq(assignments.classId, classId));
  return { ids: asg.map((a) => a.id), stats: await attemptStats(asg.map((a) => a.id)) };
}

export async function students(classId: string, teacherId: string): Promise<ClassStudent[]> {
  const cls = await teacherAccess(classId, teacherId);
  await closeExpired({ classId });
  const members = await db.select().from(classMembers).where(eq(classMembers.classId, classId)).orderBy(asc(classMembers.joinedAt));
  const ids = members.map((m) => m.userId);
  const [refs, ratings, answers, best, seen] = await Promise.all([
    userRefs(ids),
    ratingsOf(ids, cls.subjectId),
    classAnswers(classId, ids),
    bestScores(classId),
    ids.length ? db.select({ id: users.id, lastSeen: users.lastSeen }).from(users).where(inArray(users.id, ids)) : Promise.resolve([]),
  ]);
  return members.map((m) => {
    const mine = answers.filter((a) => a.userId === m.userId);
    const bests: number[] = [];
    let last: number | null = null;
    for (const aid of best.ids) {
      const s = best.stats.get(aid)?.get(m.userId);
      if (!s) continue;
      if (s.best !== null) bests.push(s.best);
      if (s.last && (!last || s.last > last)) last = s.last;
    }
    const lastSeen = seen.find((x) => x.id === m.userId)?.lastSeen.getTime() ?? null;
    const weakest = topicStats(mine).find((t) => t.answered >= 2) ?? null;
    return {
      user: refs.get(m.userId) ?? ghost(m.userId),
      joinedAt: m.joinedAt.getTime(),
      rating: ratings.get(m.userId) ?? 1200,
      accuracy: mine.length ? percentOf(mine.filter((a) => a.isCorrect).length, mine.length) : null,
      avgScore: avg(bests),
      completed: bests.length,
      lastActive: Math.max(last ?? 0, lastSeen ?? 0) || null,
      weakestTopic: weakest?.topic ?? null,
    };
  });
}

// ---------------------------------------------------------------- assignments

async function assignmentInfos(rows: AssignmentRow[], cls: ClassRow, viewerId: string, role: ClassRole): Promise<AssignmentInfo[]> {
  if (!rows.length) return [];
  const ids = rows.map((a) => a.id);
  const [members, stats] = await Promise.all([memberIds(cls.id), attemptStats(ids)]);
  const refs = role === "teacher" ? await userRefs(members) : new Map<string, ClassUser>();
  const now = Date.now();
  return rows.map((a) => {
    const s = stats.get(a.id) ?? new Map();
    const done = members.filter((u) => (s.get(u)?.finished ?? 0) > 0);
    const closed = a.dueAt.getTime() <= now;
    const base: AssignmentInfo = {
      id: a.id,
      classId: cls.id,
      className: cls.name,
      subjectId: cls.subjectId,
      title: a.title,
      topic: a.topic,
      source: a.source,
      questionCount: a.questions.length,
      dueAt: a.dueAt.getTime(),
      maxAttempts: a.maxAttempts,
      timeLimitSec: a.timeLimitSec,
      createdAt: a.createdAt.getTime(),
      closed,
      studentCount: members.length,
      doneCount: done.length,
      avgScore: avg(done.map((u) => s.get(u)!.best ?? 0)),
    };
    if (role === "teacher") {
      base.missing = members.filter((u) => !done.includes(u)).map((u) => refs.get(u) ?? ghost(u));
    } else {
      const me = s.get(viewerId);
      const used = me?.used ?? 0;
      base.my = { attemptsUsed: used, best: me?.best ?? null, inProgress: !!me?.open, canStart: !closed && !me?.open && used < a.maxAttempts };
    }
    return base;
  });
}

export async function listAssignments(classId: string, userId: string): Promise<AssignmentInfo[]> {
  const { cls, role } = await access(classId, userId);
  await closeExpired({ classId });
  const rows = await db.select().from(assignments).where(eq(assignments.classId, classId)).orderBy(desc(assignments.createdAt));
  return assignmentInfos(rows, cls, userId, role);
}

/** Open assignments across all my classes as a student (soonest due first) — for the home / classes screen. */
export async function myAssignments(userId: string): Promise<AssignmentInfo[]> {
  await closeExpired({ userId });
  const mine = await db
    .select({ c: classes })
    .from(classMembers)
    .innerJoin(classes, eq(classes.id, classMembers.classId))
    .where(eq(classMembers.userId, userId));
  const out: AssignmentInfo[] = [];
  for (const { c } of mine) {
    const rows = await db.select().from(assignments).where(eq(assignments.classId, c.id));
    out.push(...(await assignmentInfos(rows, c, userId, "student")));
  }
  return out.sort((a, b) => Number(a.closed) - Number(b.closed) || a.dueAt - b.dueAt);
}

export async function assignmentInfo(id: string, userId: string): Promise<AssignmentInfo> {
  const { a, cls, role } = await assignmentAccess(id, userId);
  await closeExpired({ assignmentId: id });
  return (await assignmentInfos([a], cls, userId, role))[0];
}

/** Bank questions a teacher can pick (approved; optionally one topic). */
export async function bankQuestions(userId: string, subjectId: string, topic?: string): Promise<Question[]> {
  await mustTeacher(userId);
  const conds = [eq(schema.questions.subjectId, subjectId), eq(schema.questions.status, "approved")];
  if (topic) conds.push(eq(schema.questions.topic, topic));
  const rows = await db.select().from(schema.questions).where(and(...conds)).orderBy(asc(schema.questions.topic), asc(schema.questions.difficultyRating)).limit(500);
  return rows.map(toFull);
}

export async function createAssignment(classId: string, teacherId: string, p: AssignmentCreatePayload): Promise<AssignmentInfo> {
  const cls = await teacherAccess(classId, teacherId);
  if (p.dueAt < Date.now() + 60_000) throw new HttpError(400, "bad_due");
  let questions: Question[];
  let source: "bank" | "notebook" = "bank";
  let topic = p.topic?.trim() || "";
  if (p.notebookQuizId) {
    if (!UUID.test(p.notebookQuizId)) throw new HttpError(404, "quiz_not_found");
    const [row] = await db
      .select({ quiz: schema.notebookQuizzes, ownerId: schema.notebooks.ownerId })
      .from(schema.notebookQuizzes)
      .innerJoin(schema.notebooks, eq(schema.notebooks.id, schema.notebookQuizzes.notebookId))
      .where(eq(schema.notebookQuizzes.id, p.notebookQuizId));
    if (!row || row.ownerId !== teacherId) throw new HttpError(404, "quiz_not_found");
    questions = row.quiz.questions;
    source = "notebook";
    topic ||= row.quiz.title;
  } else {
    const ids = [...new Set(p.questionIds ?? [])];
    if (!ids.length) throw new HttpError(400, "no_questions");
    const rows = await db.select().from(schema.questions).where(and(inArray(schema.questions.id, ids), eq(schema.questions.status, "approved")));
    if (rows.length !== ids.length) throw new HttpError(400, "unknown_questions");
    const byId = new Map(rows.map((q) => [q.id, q]));
    questions = ids.map((id) => toFull(byId.get(id)!));
    topic ||= questions[0].topic;
  }
  if (!questions.length) throw new HttpError(400, "no_questions");
  if (questions.length > MAX_QUESTIONS) throw new HttpError(400, "too_many_questions");
  const [row] = await db
    .insert(assignments)
    .values({
      classId,
      title: p.title,
      topic,
      source,
      notebookQuizId: p.notebookQuizId ?? null,
      questions,
      dueAt: new Date(p.dueAt),
      maxAttempts: p.maxAttempts ?? 1,
      timeLimitSec: p.timeLimitSec ?? null,
      createdBy: teacherId,
    })
    .returning();
  const teacher = await mustUser(teacherId);
  for (const sid of await memberIds(classId)) {
    try {
      await notifyAssignmentNew(sid, teacher, row);
    } catch (e) {
      console.error("assignment notification", e);
    }
  }
  return (await assignmentInfos([row], cls, teacherId, "teacher"))[0];
}

export async function deleteAssignment(id: string, userId: string) {
  const { role } = await assignmentAccess(id, userId);
  if (role !== "teacher") throw new HttpError(403, "forbidden");
  await db.delete(assignments).where(eq(assignments.id, id));
}

/** Teacher: one row per current student with attempts / best / last activity. */
export async function assignmentResults(id: string, userId: string): Promise<AssignmentStudentResult[]> {
  const { a, cls, role } = await assignmentAccess(id, userId);
  if (role !== "teacher") throw new HttpError(403, "forbidden");
  await closeExpired({ assignmentId: id });
  const ids = await memberIds(cls.id);
  const [refs, stats] = await Promise.all([userRefs(ids), attemptStats([a.id])]);
  const s = stats.get(a.id) ?? new Map();
  return ids
    .map((u) => {
      const x = s.get(u);
      return { user: refs.get(u) ?? ghost(u), attempts: x?.used ?? 0, best: x?.best ?? null, lastAt: x?.last ?? null, inProgress: !!x?.open };
    })
    .sort((x, y) => (y.best ?? -1) - (x.best ?? -1) || x.user.name.localeCompare(y.user.name));
}

// ---------------------------------------------------------------- attempts (server-authoritative)

const lockAttempt = async (tx: Tx, id: string) => (await tx.select().from(attempts).where(eq(attempts.id, id)).for("update"))[0] as AttemptRow | undefined;

/** Scores the rest of an attempt as unanswered and closes it. Must run inside the attempt's row lock. */
async function finalize(tx: Tx, at: AttemptRow, a: AssignmentRow, reason: "completed" | "timeout", now: number, seen: boolean) {
  const rest = [];
  for (let i = at.answered; i < a.questions.length; i++) {
    const q = a.questions[i];
    // The open question timed out: time until the deadline; never-served ones count 0.
    const timeMs = i === at.answered && at.servedAt ? Math.max(0, at.deadline.getTime() - at.servedAt.getTime()) : 0;
    rest.push({ attemptId: at.id, index: i, questionId: q.id, topic: q.topic, answer: null, isCorrect: false, timeMs });
  }
  if (rest.length) await tx.insert(answersT).values(rest).onConflictDoNothing();
  const [row] = await tx
    .update(attempts)
    .set({ answered: a.questions.length, servedAt: null, finishedAt: new Date(now), reason, seen })
    .where(eq(attempts.id, at.id))
    .returning();
  return row;
}

async function afterFinish(at: AttemptRow, a: AssignmentRow) {
  try {
    await notifyAssignmentGraded(at.userId, a, { correct: at.correct, total: at.total, percent: percentOf(at.correct, at.total) }, at.seen);
  } catch (e) {
    console.error("graded notification", e);
  }
}

/**
 * Closes open attempts whose deadline (+ grace) has passed — lazily before reads and from the sweep job.
 * Unanswered questions score 0; the student gets the "graded" notification (unread).
 */
export async function closeExpired(scope: { classId?: string; assignmentId?: string; userId?: string } = {}) {
  const conds = [isNull(attempts.finishedAt), lt(attempts.deadline, new Date(Date.now() - GRACE_MS))];
  if (scope.assignmentId) conds.push(eq(attempts.assignmentId, scope.assignmentId));
  if (scope.userId) conds.push(eq(attempts.userId, scope.userId));
  if (scope.classId) conds.push(sql`${attempts.assignmentId} in (select id from ${assignments} where class_id = ${scope.classId})`);
  const due = await db.select({ id: attempts.id, assignmentId: attempts.assignmentId }).from(attempts).where(and(...conds)).limit(500);
  for (const d of due) {
    const a = await db.query.assignments.findFirst({ where: eq(assignments.id, d.assignmentId) });
    if (!a) continue;
    const done = await db.transaction(async (tx) => {
      const at = await lockAttempt(tx, d.id);
      if (!at || at.finishedAt || at.deadline.getTime() + GRACE_MS > Date.now()) return null;
      return finalize(tx, at, a, "timeout", Date.now(), false);
    });
    if (done) await afterFinish(done, a);
  }
}

async function attemptResult(at: AttemptRow, a: AssignmentRow, forceReveal = false): Promise<AttemptResult> {
  const [rows, all] = await Promise.all([
    db.select().from(answersT).where(eq(answersT.attemptId, at.id)).orderBy(asc(answersT.index)),
    db.select({ correct: attempts.correct, total: attempts.total, finishedAt: attempts.finishedAt }).from(attempts).where(and(eq(attempts.assignmentId, a.id), eq(attempts.userId, at.userId))),
  ]);
  const attemptsLeft = Math.max(0, a.maxAttempts - all.length);
  const revealed = forceReveal || attemptsLeft === 0 || a.dueAt.getTime() <= Date.now();
  const best = Math.max(0, ...all.filter((x) => x.finishedAt).map((x) => percentOf(x.correct, x.total)));
  return {
    attemptId: at.id,
    assignmentId: a.id,
    number: at.number,
    correct: at.correct,
    total: at.total,
    percent: percentOf(at.correct, at.total),
    startedAt: at.startedAt.getTime(),
    finishedAt: (at.finishedAt ?? new Date()).getTime(),
    reason: at.reason ?? "completed",
    revealed,
    best,
    attemptsLeft,
    items: rows.map((r) => {
      const q = a.questions[r.index];
      return {
        index: r.index,
        questionId: r.questionId,
        stem: q?.stem ?? "",
        topic: r.topic,
        options: q?.options ?? [],
        answer: r.answer ?? null,
        correct: r.isCorrect,
        timeMs: r.timeMs,
        ...(revealed && q ? { correctAnswer: q.correctAnswer, explanation: q.explanation } : {}),
      };
    }),
  };
}

async function openAttempt(assignmentId: string, userId: string) {
  return db.query.assignmentAttempts.findFirst({
    where: and(eq(attempts.assignmentId, assignmentId), eq(attempts.userId, userId), isNull(attempts.finishedAt)),
  });
}

/** Serves the attempt's open question (same one again on refresh) or opens the next; closes it on timeout. */
async function serve(attemptId: string, a: AssignmentRow): Promise<AssignmentNextResponse> {
  const box: { finished: AttemptRow | null } = { finished: null };
  const res = await db.transaction(async (tx) => {
    let at = await lockAttempt(tx, attemptId);
    if (!at) throw new HttpError(404, "not_found");
    const now = Date.now();
    if (at.finishedAt) return at;
    if (now > at.deadline.getTime() + GRACE_MS) {
      box.finished = await finalize(tx, at, a, "timeout", now, true);
      return box.finished;
    }
    if (!at.servedAt) [at] = await tx.update(attempts).set({ servedAt: new Date(now) }).where(eq(attempts.id, at.id)).returning();
    return {
      done: false as const,
      attemptId: at.id,
      number: at.number,
      index: at.answered,
      total: at.total,
      question: toPublic(a.questions[at.answered]),
      deadline: at.deadline.getTime(),
      windowMs: at.deadline.getTime() - at.startedAt.getTime(),
      serverNow: Date.now(),
    };
  });
  if ("done" in res) return res;
  if (box.finished) await afterFinish(box.finished, a);
  return { done: true, result: await attemptResult(res, a) };
}

async function mustStudent(id: string, userId: string) {
  const r = await assignmentAccess(id, userId);
  if (r.role !== "student") throw new HttpError(403, "teacher");
  return r.a;
}

/** Starts a new attempt, or resumes the open one. 409 past_due / no_attempts_left. */
export async function startAttempt(id: string, userId: string): Promise<AssignmentNextResponse> {
  const a = await mustStudent(id, userId);
  await closeExpired({ assignmentId: id, userId });
  const open = await openAttempt(id, userId);
  if (open) return serve(open.id, a);
  const now = Date.now();
  if (a.dueAt.getTime() <= now) throw new HttpError(409, "past_due");
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(attempts).where(and(eq(attempts.assignmentId, id), eq(attempts.userId, userId)));
  if (n >= a.maxAttempts) throw new HttpError(409, "no_attempts_left");
  const deadline = Math.min(a.timeLimitSec ? now + a.timeLimitSec * 1000 : Infinity, a.dueAt.getTime());
  const [row] = await db
    .insert(attempts)
    .values({ assignmentId: id, userId, number: n + 1, startedAt: new Date(now), deadline: new Date(deadline), total: a.questions.length })
    .onConflictDoNothing()
    .returning();
  // A parallel start won the attempt number → resume that one.
  const at = row ?? (await openAttempt(id, userId));
  if (!at) throw new HttpError(409, "no_attempts_left");
  return serve(at.id, a);
}

/** The current attempt's question, or the latest result when nothing is open. 409 no_attempt before the first start. */
export async function nextQuestion(id: string, userId: string): Promise<AssignmentNextResponse> {
  const a = await mustStudent(id, userId);
  const open = await openAttempt(id, userId);
  if (open) return serve(open.id, a);
  const last = await db.query.assignmentAttempts.findFirst({ where: and(eq(attempts.assignmentId, id), eq(attempts.userId, userId)), orderBy: desc(attempts.number) });
  if (!last) throw new HttpError(409, "no_attempt");
  return { done: true, result: await attemptResult(last, a) };
}

export async function submitAnswer(id: string, userId: string, p: { questionId: string; answer: string[] }): Promise<AssignmentAnswerResponse> {
  const at0 = Date.now();
  const a = await mustStudent(id, userId);
  const open = await openAttempt(id, userId);
  if (!open) throw new HttpError(409, "no_attempt");
  const r = await db.transaction(async (tx) => {
    const at = await lockAttempt(tx, open.id);
    if (!at || at.finishedAt) throw new HttpError(409, "no_attempt");
    if (!at.servedAt) throw new HttpError(409, "no_open_question");
    const q = a.questions[at.answered];
    if (q.id !== p.questionId) throw new HttpError(409, "wrong_question");
    const index = at.answered;
    if (at0 > at.deadline.getTime() + GRACE_MS) return { index, late: true, row: await finalize(tx, at, a, "timeout", at0, true) };
    const isCorrect = isCorrectAnswer(q, p.answer);
    await tx
      .insert(answersT)
      .values({ attemptId: at.id, index, questionId: q.id, topic: q.topic, answer: p.answer, isCorrect, timeMs: Math.max(0, at0 - at.servedAt.getTime()) })
      .onConflictDoNothing();
    const answered = index + 1;
    const last = answered >= at.total;
    const [row] = await tx
      .update(attempts)
      .set({
        answered,
        correct: at.correct + (isCorrect ? 1 : 0),
        servedAt: null,
        ...(last ? { finishedAt: new Date(at0), reason: "completed" as const, seen: true } : {}),
      })
      .where(eq(attempts.id, at.id))
      .returning();
    return { index, late: false, row };
  });
  const done = !!r.row.finishedAt;
  if (done) await afterFinish(r.row, a);
  return { index: r.index, late: r.late, done, ...(done ? { result: await attemptResult(r.row, a) } : {}) };
}

export async function focusLost(id: string, userId: string) {
  if (!UUID.test(id)) return;
  await db
    .update(attempts)
    .set({ tabSwitches: sql`${attempts.tabSwitches} + 1` })
    .where(and(eq(attempts.assignmentId, id), eq(attempts.userId, userId), isNull(attempts.finishedAt)));
}

/** Finished attempts: mine, or (teacher) a student's via `of` — the teacher always sees the answers. */
export async function attemptResults(id: string, userId: string, of?: string): Promise<AttemptResult[]> {
  const { a, cls, role } = await assignmentAccess(id, userId);
  let target = userId;
  if (of) {
    if (role !== "teacher") throw new HttpError(403, "forbidden");
    const u = UUID.test(of) ? await db.query.users.findFirst({ where: eq(users.id, of) }) : await db.query.users.findFirst({ where: eq(users.username, of.toLowerCase()) });
    if (!u) throw new HttpError(404, "user_not_found");
    target = u.id;
  } else if (role === "teacher") return [];
  void cls;
  await closeExpired({ assignmentId: id, userId: target });
  const rows = await db
    .select()
    .from(attempts)
    .where(and(eq(attempts.assignmentId, id), eq(attempts.userId, target), sql`${attempts.finishedAt} is not null`))
    .orderBy(asc(attempts.number));
  return Promise.all(rows.map((r) => attemptResult(r, a, !!of)));
}

// ---------------------------------------------------------------- analytics / leaderboard / duels

export async function analytics(classId: string, teacherId: string): Promise<ClassAnalytics> {
  const cls = await teacherAccess(classId, teacherId);
  await closeExpired({ classId });
  const ids = await memberIds(classId);
  const rows = await db.select().from(assignments).where(eq(assignments.classId, classId)).orderBy(desc(assignments.createdAt));
  const [answers, stats, ratings] = await Promise.all([classAnswers(classId, ids), attemptStats(rows.map((a) => a.id)), ratingsOf(ids, cls.subjectId)]);
  const topics = topicStats(answers);
  const perQ = new Map<string, { answered: number; wrong: number; topic: string; stem: string }>();
  const stemOf = new Map(rows.flatMap((a) => a.questions.map((q) => [q.id, q.stem] as const)));
  for (const r of answers) {
    const x = perQ.get(r.questionId) ?? { answered: 0, wrong: 0, topic: r.topic, stem: stemOf.get(r.questionId) ?? "" };
    x.answered++;
    if (!r.isCorrect) x.wrong++;
    perQ.set(r.questionId, x);
  }
  const hardest = [...perQ]
    .filter(([, x]) => x.answered >= 2)
    .map(([questionId, x]) => ({ questionId, stem: x.stem, topic: x.topic, answered: x.answered, wrongPct: percentOf(x.wrong, x.answered) }))
    .sort((a, b) => b.wrongPct - a.wrongPct || b.answered - a.answered)
    .slice(0, 5);
  const bands = new Map<number, number>();
  for (let b = 1000; b <= 1800; b += 100) bands.set(b, 0);
  for (const u of ids) {
    const b = Math.max(1000, Math.min(1800, Math.floor((ratings.get(u) ?? 1200) / 100) * 100));
    bands.set(b, (bands.get(b) ?? 0) + 1);
  }
  const perAssignment = rows.map((a) => {
    const s = stats.get(a.id) ?? new Map();
    const done = ids.filter((u) => (s.get(u)?.finished ?? 0) > 0);
    return { id: a.id, title: a.title, doneCount: done.length, avgScore: avg(done.map((u) => s.get(u)!.best ?? 0)) };
  });
  const slots = rows.length * ids.length;
  const doneSlots = perAssignment.reduce((s, a) => s + a.doneCount, 0);
  const allBest = rows.flatMap((a) => ids.map((u) => stats.get(a.id)?.get(u)?.best).filter((x): x is number => x !== null && x !== undefined));
  return {
    studentCount: ids.length,
    assignmentCount: rows.length,
    donePct: slots ? percentOf(doneSlots, slots) : 0,
    avgScore: avg(allBest),
    topics,
    weakTopics: topics.filter((t) => t.answered >= 3 && t.accuracy < 60).map((t) => t.topic),
    hardest,
    ratingBands: [...bands].map(([band, count]) => ({ band, count })),
    assignments: perAssignment,
  };
}

export async function leaderboard(classId: string, viewerId: string): Promise<ClassLeaderRow[]> {
  const { cls } = await access(classId, viewerId);
  await closeExpired({ classId });
  const ids = await memberIds(classId);
  const week = weekOf(new Date()).key;
  const [refs, ratings, best, xp] = await Promise.all([
    userRefs(ids),
    ratingsOf(ids, cls.subjectId),
    bestScores(classId),
    ids.length
      ? db.select({ userId: schema.leagueMembers.userId, xp: schema.leagueMembers.xp }).from(schema.leagueMembers).where(and(eq(schema.leagueMembers.week, week), inArray(schema.leagueMembers.userId, ids)))
      : Promise.resolve([]),
  ]);
  const rows = ids.map((u) => {
    const bests = best.ids.map((aid) => best.stats.get(aid)?.get(u)?.best).filter((x): x is number => x !== null && x !== undefined);
    return {
      user: refs.get(u) ?? ghost(u),
      points: bests.reduce((s, x) => s + x, 0),
      completed: bests.length,
      avgScore: avg(bests),
      rating: ratings.get(u) ?? 1200,
      weeklyXp: xp.find((x) => x.userId === u)?.xp ?? 0,
      isMe: u === viewerId,
    };
  });
  rows.sort((a, b) => b.points - a.points || b.rating - a.rating || a.user.name.localeCompare(b.user.name));
  return rows.map((r, i) => ({ rank: i + 1, ...r }));
}

/** In-class duel: a /d/:code challenge (same as POST /challenges) sent to a classmate as a duel_invite notification. */
export async function classDuel(classId: string, userId: string, p: { opponent: string; mode: DuelMode; rated?: boolean }): Promise<ChallengeInfo> {
  const { cls } = await access(classId, userId);
  const opp = UUID.test(p.opponent)
    ? await db.query.users.findFirst({ where: eq(users.id, p.opponent) })
    : await db.query.users.findFirst({ where: eq(users.username, p.opponent.trim().toLowerCase()) });
  if (!opp || opp.id === userId) throw new HttpError(404, "user_not_found");
  const inClass = opp.id === cls.teacherId || (await db.query.classMembers.findFirst({ where: and(eq(classMembers.classId, classId), eq(classMembers.userId, opp.id)) }));
  if (!inClass) throw new HttpError(404, "user_not_found");
  const row = await createChallenge(userId, cls.subjectId, p.mode, p.rated ?? false);
  const c: ChatChallenge = { code: row.code, subjectId: row.subjectId, mode: row.mode as DuelMode, rated: row.rated, expiresAt: row.expiresAt.getTime() };
  const me = await mustUser(userId);
  await notifyChallengeLink(opp.id, me, c);
  return challengeInfo(row, userId);
}

// ---------------------------------------------------------------- job

/** Due soon → students without a finished attempt (once); due date passed → summary to the teacher (once). */
export async function sweepAssignments(now = new Date()) {
  await closeExpired();
  const soonMs = config.ASSIGNMENT_DUE_SOON_HOURS * 3_600_000;
  // Due soon: claimed atomically. Assignments created inside the window already got "new" — claim them silently.
  const soon = await db
    .update(assignments)
    .set({ dueSoonAt: now })
    .where(and(isNull(assignments.dueSoonAt), sql`${assignments.dueAt} > ${now}`, sql`${assignments.dueAt} <= ${new Date(now.getTime() + soonMs)}`))
    .returning();
  for (const a of soon) {
    if (a.createdAt.getTime() > a.dueAt.getTime() - soonMs) continue;
    const ids = await memberIds(a.classId);
    const s = (await attemptStats([a.id])).get(a.id) ?? new Map();
    for (const u of ids) {
      if ((s.get(u)?.finished ?? 0) > 0) continue;
      await notifyAssignmentDueSoon(u, a).catch((e) => console.error("due soon notification", e));
    }
  }
  const closed = await db
    .update(assignments)
    .set({ closedAt: now })
    .where(and(isNull(assignments.closedAt), sql`${assignments.dueAt} <= ${now}`))
    .returning();
  for (const a of closed) {
    const cls = await db.query.classes.findFirst({ where: eq(classes.id, a.classId) });
    if (!cls) continue;
    const ids = await memberIds(a.classId);
    const s = (await attemptStats([a.id])).get(a.id) ?? new Map();
    const done = ids.filter((u) => (s.get(u)?.finished ?? 0) > 0).length;
    await notifyAssignmentClosed(cls.teacherId, a, done, ids.length).catch((e) => console.error("closed notification", e));
  }
}

let sweeping = false;
export function startTeacherJobs() {
  const tick = () => {
    if (sweeping) return;
    sweeping = true;
    sweepAssignments()
      .catch((e) => console.error("assignment sweep", e))
      .finally(() => (sweeping = false));
  };
  tick();
  setInterval(tick, config.TEACHER_SWEEP_MS).unref();
}
