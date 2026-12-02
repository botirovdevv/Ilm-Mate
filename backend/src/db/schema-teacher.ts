// Teacher classes and assignments (PRD §8.8). Re-exported from schema.ts so drizzle-kit and `db.query` see these tables.
// Logic: src/teacher/teacher.ts. An assignment stores a snapshot of its questions (bank picks or a notebook quiz),
// so later edits to the bank / notebook never change a set students already answered.
import { boolean, doublePrecision, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import type { Question } from "../contract/domain.js";
import { users } from "./schema.js";

export const classes = pgTable(
  "classes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** 6-char join code (A–Z, 2–9) students type on /classes. */
    code: text("code").notNull().unique(),
    name: text("name").notNull(),
    subjectId: text("subject_id").notNull(),
    teacherId: uuid("teacher_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("classes_teacher_idx").on(t.teacherId)],
);

/** Students of a class (the teacher is not a member row). Leaving / removal deletes the row; attempts stay. */
export const classMembers = pgTable(
  "class_members",
  {
    classId: uuid("class_id").notNull().references(() => classes.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.classId, t.userId] }), index("class_members_user_idx").on(t.userId)],
);

export const assignments = pgTable(
  "assignments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    classId: uuid("class_id").notNull().references(() => classes.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    topic: text("topic").notNull(),
    source: text("source", { enum: ["bank", "notebook"] }).notNull().default("bank"),
    /** The notebook quiz it was made from (informational; the questions are snapshotted below). */
    notebookQuizId: uuid("notebook_quiz_id"),
    /** Full questions incl. answers — never sent to students before the reveal. */
    questions: jsonb("questions").$type<Question[]>().notNull(),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    maxAttempts: integer("max_attempts").notNull().default(1),
    /** Per-attempt time limit; null = until the due date. */
    timeLimitSec: integer("time_limit_sec"),
    createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** Claimed by the job when the "due soon" notifications went out. */
    dueSoonAt: timestamp("due_soon_at", { withTimezone: true }),
    /** Claimed by the job after the due date passed (teacher summary sent). */
    closedAt: timestamp("closed_at", { withTimezone: true }),
  },
  (t) => [index("assignments_class_idx").on(t.classId, t.createdAt), index("assignments_due_idx").on(t.dueAt)],
);

/**
 * One try of a student. The server serves question `answered` (opened at `servedAt`) and owns `deadline`
 * (= min(start + time limit, due date)). `finishedAt` set = scored; reason completed / timeout.
 */
export const assignmentAttempts = pgTable(
  "assignment_attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    assignmentId: uuid("assignment_id").notNull().references(() => assignments.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    deadline: timestamp("deadline", { withTimezone: true }).notNull(),
    servedAt: timestamp("served_at", { withTimezone: true }),
    answered: integer("answered").notNull().default(0),
    correct: integer("correct").notNull().default(0),
    total: integer("total").notNull(),
    tabSwitches: integer("tab_switches").notNull().default(0),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    reason: text("reason", { enum: ["completed", "timeout"] }),
    /** The "graded" notification was stored as already read (the student saw the result screen). */
    seen: boolean("seen").notNull().default(false),
  },
  (t) => [
    uniqueIndex("assignment_attempts_number_idx").on(t.assignmentId, t.userId, t.number),
    index("assignment_attempts_open_idx").on(t.finishedAt, t.deadline),
  ],
);

export const assignmentAnswers = pgTable(
  "assignment_answers",
  {
    attemptId: uuid("attempt_id").notNull().references(() => assignmentAttempts.id, { onDelete: "cascade" }),
    index: integer("index").notNull(),
    questionId: text("question_id").notNull(),
    topic: text("topic").notNull(),
    /** null = not answered (timeout). */
    answer: jsonb("answer").$type<string[] | null>(),
    isCorrect: boolean("is_correct").notNull(),
    timeMs: integer("time_ms").notNull(),
  },
  (t) => [primaryKey({ columns: [t.attemptId, t.index] })],
);

/** Teacher-run duel between two students of a class (src/teacher/class-duels.ts). */
export const classDuels = pgTable(
  "class_duels",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    classId: uuid("class_id").notNull().references(() => classes.id, { onDelete: "cascade" }),
    teacherId: uuid("teacher_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    aId: uuid("a_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    bId: uuid("b_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    subjectId: text("subject_id").notNull(),
    mode: text("mode").notNull(),
    rated: boolean("rated").notNull().default(false),
    status: text("status", { enum: ["pending", "live", "finished", "aborted", "expired", "cancelled"] }).notNull().default("pending"),
    duelId: uuid("duel_id"),
    scoreA: doublePrecision("score_a"),
    scoreB: doublePrecision("score_b"),
    winnerId: uuid("winner_id"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
  },
  (t) => [index("class_duels_class_idx").on(t.classId, t.createdAt), index("class_duels_a_idx").on(t.aId), index("class_duels_b_idx").on(t.bId)],
);
