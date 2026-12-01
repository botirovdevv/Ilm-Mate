// Email + password login (src/login/email-auth.ts). Credentials live outside `users` so no `select()` of a user row
// can ever carry a password hash.
import { index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./schema.js";

/** One verified email + password per user. Rows exist only after the address was verified via the emailed link. */
export const emailLogins = pgTable("email_logins", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  /** Lower-cased, trimmed. */
  email: text("email").notNull().unique(),
  /** argon2id (PHC string). */
  passwordHash: text("password_hash").notNull(),
  verifiedAt: timestamp("verified_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Single-use emailed links. Only a SHA-256 of the random token is stored.
 * - kind `verify`: a pending sign-up (user_id null; password_hash + name kept here until the link is opened) or
 *   linking email+password to an existing account (user_id set).
 * - kind `reset`: password reset for the email_logins row of user_id.
 */
export const emailTokens = pgTable(
  "email_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: text("kind", { enum: ["verify", "reset"] }).notNull(),
    email: text("email").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    passwordHash: text("password_hash"),
    name: text("name"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    ip: text("ip"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("email_tokens_email_idx").on(t.email, t.kind, t.createdAt)],
);
