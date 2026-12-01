// Moderation (src/moderation/) + profile badges. Re-exported from schema.ts so drizzle-kit and `db.query` see these tables.
// Reports themselves live in `reports` (schema.ts); platform roles in `users.role` (moderator / admin).
import { index, jsonb, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { duels, users } from "./schema.js";

/**
 * A warning or a ban given by a moderator. Ban: `until` null = permanent; active while `liftedAt` is null and
 * `until` is in the future. Warnings are just a record + a `moderation` notification.
 */
export const userSanctions = pgTable(
  "user_sanctions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["warn", "ban"] }).notNull(),
    reason: text("reason").notNull().default(""),
    until: timestamp("until", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    liftedAt: timestamp("lifted_at", { withTimezone: true }),
    liftedBy: uuid("lifted_by").references(() => users.id, { onDelete: "set null" }),
  },
  (t) => [index("user_sanctions_user_idx").on(t.userId, t.createdAt)],
);

/** Audit log: every moderator / admin action (append-only). */
export const moderationLog = pgTable(
  "moderation_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    /** e.g. report.dismiss, report.remove, user.warn, user.ban, user.unban, duel.dismiss, question.approve, role.set */
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id").notNull(),
    /** The user the action was about (reported user, content author, flagged player). */
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("moderation_log_created_idx").on(t.createdAt), index("moderation_log_user_idx").on(t.userId)],
);

/** A moderator closed an anti-cheat flag (`duel_players.suspicious`) for one player of one duel. */
export const duelFlagReviews = pgTable(
  "duel_flag_reviews",
  {
    duelId: uuid("duel_id").notNull().references(() => duels.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    action: text("action", { enum: ["dismiss", "warn", "ban"] }).notNull(),
    reviewedBy: uuid("reviewed_by").references(() => users.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.duelId, t.userId] })],
);

/** Profile badges earned on the server (e.g. `champion` = "Turnir g‘olibi", one row per won tournament in `ref`). */
export const userBadges = pgTable(
  "user_badges",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    /** What earned it (tournament id …); "" for one-off badges. */
    ref: text("ref").notNull().default(""),
    awardedAt: timestamp("awarded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.code, t.ref] })],
);
