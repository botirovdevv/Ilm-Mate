// Study rooms (PRD §7): rooms, membership with roles, room chat. Audio/video runs on LiveKit (src/rooms/livekit.ts);
// the LiveKit room name is the room uuid and each participant identity is the user id.
// Re-exported from schema.ts so drizzle-kit and `db.query` see these tables.
import { boolean, index, integer, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./schema.js";

export const rooms = pgTable(
  "rooms",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** 6-char join code (A–Z, 2–9), shown in the UI and used in URLs `/rooms/:code`. */
    code: text("code").notNull().unique(),
    name: text("name").notNull(),
    type: text("type", { enum: ["focus", "lesson", "quiz", "coop", "free"] }).notNull().default("focus"),
    subjectId: text("subject_id").notNull(),
    topic: text("topic"),
    /** public = listed for everyone; private = only members see it in the list, others join with the code. */
    visibility: text("visibility", { enum: ["public", "private"] }).notNull().default("public"),
    capacity: integer("capacity").notNull().default(10),
    /**
     * Open-room moderation (PRD §5.4): a public room made by a minor (or an unknown age) waits for a moderator
     * (`pending`) before it is listed; until then it works like a private room (join with the code).
     */
    approval: text("approval", { enum: ["approved", "pending", "rejected"] }).notNull().default("approved"),
    hostId: uuid("host_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** Optional start time: before it only host/moderators get a media token. */
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /** Set when the host closes the room (no more joins / tokens). */
    closedAt: timestamp("closed_at", { withTimezone: true }),
  },
  (t) => [index("rooms_visibility_idx").on(t.visibility, t.closedAt), index("rooms_host_idx").on(t.hostId)],
);

export const roomMembers = pgTable(
  "room_members",
  {
    roomId: uuid("room_id").notNull().references(() => rooms.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    role: text("role", { enum: ["host", "moderator", "member"] }).notNull().default("member"),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
    /** null = currently in the room (counts toward capacity). Set on leave / kick / LiveKit participant_left. */
    leftAt: timestamp("left_at", { withTimezone: true }),
    /** Kicked members cannot rejoin. */
    kickedAt: timestamp("kicked_at", { withTimezone: true }),
    /** Connected to the LiveKit room right now (kept by the webhook). */
    live: boolean("live").notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.roomId, t.userId] }), index("room_members_user_idx").on(t.userId)],
);

export const roomMessages = pgTable(
  "room_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    roomId: uuid("room_id").notNull().references(() => rooms.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("room_messages_room_idx").on(t.roomId, t.createdAt)],
);
