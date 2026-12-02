// Database schema (PRD §9.2). Drizzle ORM + PostgreSQL.
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";
import type { ChatChallenge, IntegrityReason, NotificationKind } from "../contract/events.js";
import type { Question } from "../contract/domain.js";

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  username: text("username").notNull().unique(),
  name: text("name").notNull(),
  avatarColor: text("avatar_color").notNull().default("#3f8a24"),
  region: text("region"),
  school: text("school"),
  role: text("role", { enum: ["student", "teacher", "moderator", "admin", "bot"] }).notNull().default("student"),
  birthYear: integer("birth_year"),
  xp: integer("xp").notNull().default(0),
  streak: integer("streak").notNull().default(0),
  /** Weekly XP league tier (PRD §8.3): 0 = Bronza … 9 = Olmos (src/leagues/leagues.ts). Changed only by the week-end job. */
  leagueTier: integer("league_tier").notNull().default(0),
  // Linked login identities (PRD §2.2). Private: never return these from public endpoints (see publicUser()).
  telegramId: text("telegram_id").unique(),
  googleSub: text("google_sub").unique(),
  phone: text("phone").unique(), // E.164, e.g. +998901234567
  email: text("email"),
  /** false until a user created by Telegram/Google/phone picks their own username (onboarding). */
  usernameSet: boolean("username_set").notNull().default(true),
  /** Privacy settings (src/social/privacy.ts); null = defaults (stricter for minors / unknown age). */
  privacy: jsonb("privacy").$type<Partial<import("../social/privacy.js").Privacy>>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastSeen: timestamp("last_seen", { withTimezone: true }).notNull().defaultNow(),
});

/** Glicko-2 rating per (user, subject, mode). PRD §4.8 */
export const ratings = pgTable(
  "ratings",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    subjectId: text("subject_id").notNull(),
    mode: text("mode").notNull(),
    rating: real("rating").notNull().default(1200),
    rd: real("rd").notNull().default(350),
    vol: real("vol").notNull().default(0.06),
    games: integer("games").notNull().default(0),
    wins: integer("wins").notNull().default(0),
    losses: integer("losses").notNull().default(0),
    draws: integer("draws").notNull().default(0),
    peak: real("peak").notNull().default(1200),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.subjectId, t.mode] }), index("ratings_board_idx").on(t.subjectId, t.mode, t.rating)],
);

export const ratingHistory = pgTable(
  "rating_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    subjectId: text("subject_id").notNull(),
    mode: text("mode").notNull(),
    rating: real("rating").notNull(),
    duelId: uuid("duel_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("rating_history_user_idx").on(t.userId, t.subjectId, t.mode, t.createdAt)],
);

/** PRD §3.4 question model. `correctAnswer` never leaves the server during a duel. */
export const questions = pgTable(
  "questions",
  {
    id: text("id").primaryKey(),
    subjectId: text("subject_id").notNull(),
    topic: text("topic").notNull(),
    type: text("type").notNull().default("mcq"),
    stem: text("stem").notNull(),
    options: jsonb("options").$type<{ id: string; text: string }[]>().notNull(),
    correctAnswer: jsonb("correct_answer").$type<string[]>().notNull(),
    explanation: text("explanation").notNull().default(""),
    distractorNotes: jsonb("distractor_notes").$type<Record<string, string>>(),
    difficultyRating: real("difficulty_rating").notNull().default(1200),
    difficultyLabel: text("difficulty_label").notNull().default("medium"),
    avgTimeSec: real("avg_time_sec").notNull().default(35),
    timesAnswered: integer("times_answered").notNull().default(0),
    timesCorrect: integer("times_correct").notNull().default(0),
    source: text("source").notNull().default("platform"),
    // Content strategy (PRD §5.5): origin + licence + attribution of every question.
    origin: text("origin", { enum: ["verified", "ai", "community"] }).notNull().default("verified"),
    license: text("license").notNull().default("Ilm-Mate"),
    sourceName: text("source_name"),
    sourceUrl: text("source_url"),
    reviewedBy: uuid("reviewed_by"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    authorId: uuid("author_id"),
    status: text("status", { enum: ["draft", "pending", "approved", "rejected", "archived"] }).notNull().default("approved"),
    reportCount: integer("report_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("questions_subject_idx").on(t.subjectId, t.status, t.difficultyRating), index("questions_author_idx").on(t.authorId)],
);

export const duels = pgTable("duels", {
  id: uuid("id").primaryKey().defaultRandom(),
  mode: text("mode").notNull(),
  subjectId: text("subject_id").notNull(),
  rated: boolean("rated").notNull(),
  status: text("status", { enum: ["waiting", "active", "finished", "aborted"] }).notNull().default("active"),
  source: text("source", { enum: ["quick", "friend", "link", "notebook", "bot", "tournament", "class"] }).notNull().default("quick"),
  reason: text("reason"),
  winnerId: uuid("winner_id"),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  endedAt: timestamp("ended_at", { withTimezone: true }),
});

export const duelPlayers = pgTable(
  "duel_players",
  {
    duelId: uuid("duel_id").notNull().references(() => duels.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    seat: integer("seat").notNull(), // 0 | 1
    score: real("score").notNull().default(0),
    totalTimeMs: integer("total_time_ms").notNull().default(0),
    ratingBefore: real("rating_before").notNull(),
    ratingAfter: real("rating_after"),
    outcome: text("outcome", { enum: ["win", "loss", "draw"] }),
    tabSwitches: integer("tab_switches").notNull().default(0),
    /** Anti-cheat (PRD §4.11): set at duel end by realtime/anticheat.ts. */
    suspicious: boolean("suspicious").notNull().default(false),
    suspicionReasons: jsonb("suspicion_reasons").$type<IntegrityReason[]>().notNull().default([]),
    xp: integer("xp").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.duelId, t.userId] }), index("duel_players_user_idx").on(t.userId)],
);

export const duelQuestions = pgTable(
  "duel_questions",
  {
    duelId: uuid("duel_id").notNull().references(() => duels.id, { onDelete: "cascade" }),
    questionId: text("question_id").notNull().references(() => questions.id),
    order: integer("order").notNull(),
  },
  (t) => [primaryKey({ columns: [t.duelId, t.order] })],
);

export const duelAnswers = pgTable(
  "duel_answers",
  {
    duelId: uuid("duel_id").notNull().references(() => duels.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    questionId: text("question_id").notNull(),
    answer: jsonb("answer").$type<string[] | null>(),
    isCorrect: boolean("is_correct").notNull(),
    timeMs: integer("time_ms").notNull(),
    confident: boolean("confident").notNull().default(false),
    points: real("points").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.duelId, t.userId, t.questionId] })],
);

export const friendships = pgTable(
  "friendships",
  {
    requesterId: uuid("requester_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    addresseeId: uuid("addressee_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    status: text("status", { enum: ["pending", "accepted", "blocked"] }).notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.requesterId, t.addresseeId] })],
);

export const reviewComments = pgTable("review_comments", {
  id: uuid("id").primaryKey().defaultRandom(),
  duelId: uuid("duel_id").notNull().references(() => duels.id, { onDelete: "cascade" }),
  questionId: text("question_id").notNull(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  text: text("text").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const reports = pgTable("reports", {
  id: uuid("id").primaryKey().defaultRandom(),
  reporterId: uuid("reporter_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  targetType: text("target_type", { enum: ["question", "user", "room", "message", "room_message", "post", "comment"] }).notNull(),
  targetId: text("target_id").notNull(),
  reason: text("reason").notNull(),
  category: text("category"),
  /** high = child-safety category / keywords (src/moderation/moderation.ts severityOf()); sorted first in the queue. */
  severity: text("severity", { enum: ["high", "normal"] }).notNull().default("normal"),
  status: text("status", { enum: ["open", "resolved", "rejected"] }).notNull().default("open"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  // Moderation queue (src/moderation/): who wrote the reported content (the user for user reports), a text
  // snapshot taken at report time (message / post text, recent chat lines), and how a moderator closed it.
  contentAuthorId: uuid("content_author_id").references(() => users.id, { onDelete: "set null" }),
  snapshot: jsonb("snapshot").$type<{ text?: string; lines?: { text: string; at: number }[]; communitySlug?: string; postId?: string; roomCode?: string }>(),
  resolvedBy: uuid("resolved_by").references(() => users.id, { onDelete: "set null" }),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  action: text("action"),
});

/** Phone OTP codes (PRD §2.2). Only an HMAC of the code is stored. */
export const phoneOtps = pgTable(
  "phone_otps",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    phone: text("phone").notNull(),
    codeHash: text("code_hash").notNull(),
    attempts: integer("attempts").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    ip: text("ip"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("phone_otps_phone_idx").on(t.phone, t.createdAt)],
);

/** Friend challenge via link `/d/:code` (PRD §4.1.3). Single use; expires after CHALLENGE_TTL_MS. */
export const challenges = pgTable(
  "challenges",
  {
    code: text("code").primaryKey(),
    creatorId: uuid("creator_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    subjectId: text("subject_id").notNull(),
    mode: text("mode").notNull(),
    rated: boolean("rated").notNull().default(false),
    status: text("status", { enum: ["open", "accepted", "cancelled"] }).notNull().default("open"),
    acceptedBy: uuid("accepted_by").references(() => users.id, { onDelete: "set null" }),
    duelId: uuid("duel_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("challenges_creator_idx").on(t.creatorId, t.createdAt)],
);

/**
 * Daily (async) duels: one row per seat of a `duels` row with mode 'daily' (see src/daily/daily.ts).
 * Each seat plays the same question set on its own schedule before `deadline`; the server serves one
 * question at a time (`servedAt` = the open question's start; its per-question timer runs from there).
 * `userId` is null for the empty seat of a random seek (duel status 'waiting').
 */
export const dailySeats = pgTable(
  "daily_seats",
  {
    duelId: uuid("duel_id").notNull().references(() => duels.id, { onDelete: "cascade" }),
    seat: integer("seat").notNull(), // 0 = creator, 1 = opponent
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    /** Questions closed so far (answered or timed out) = index of the open / next question. */
    answered: integer("answered").notNull().default(0),
    /** Set while question `answered` is open. */
    servedAt: timestamp("served_at", { withTimezone: true }),
    score: real("score").notNull().default(0),
    correctTimeMs: integer("correct_time_ms").notNull().default(0),
    confidenceLeft: integer("confidence_left").notNull().default(2),
    tabSwitches: integer("tab_switches").notNull().default(0),
    joinedAt: timestamp("joined_at", { withTimezone: true }),
    /** The whole set must be played before this (DAILY_TURN_MS after joining). */
    deadline: timestamp("deadline", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    /** Ran out of time without opening a single question (forfeit). */
    forfeited: boolean("forfeited").notNull().default(false),
    /** Last "remind" sent to this seat's player by the opponent (rate limit: once per DAILY_REMIND_HOURS). */
    remindedAt: timestamp("reminded_at", { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.duelId, t.seat] }), index("daily_seats_user_idx").on(t.userId), index("daily_seats_deadline_idx").on(t.deadline)],
);

/** 1:1 direct-message conversation (PRD §5.3). `userA` < `userB` (string order), so a pair has one row. */
export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userA: uuid("user_a").notNull().references(() => users.id, { onDelete: "cascade" }),
    userB: uuid("user_b").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** Each side's read marker: messages from the other side created after it are unread. */
    aReadAt: timestamp("a_read_at", { withTimezone: true }),
    bReadAt: timestamp("b_read_at", { withTimezone: true }),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("conversations_pair_idx").on(t.userA, t.userB),
    index("conversations_a_idx").on(t.userA, t.lastMessageAt),
    index("conversations_b_idx").on(t.userB, t.lastMessageAt),
  ],
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id").notNull().references(() => conversations.id, { onDelete: "cascade" }),
    senderId: uuid("sender_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["text", "duel_invite"] }).notNull().default("text"),
    text: text("text").notNull(),
    /** duel_invite only: the `/d/:code` challenge it carries. */
    challenge: jsonb("challenge").$type<ChatChallenge>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("messages_conversation_idx").on(t.conversationId, t.createdAt)],
);

/** In-app notifications (PRD §5.5). `text`/`href` are rendered at insert time (Uzbek UI). */
export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").$type<NotificationKind>().notNull(),
    text: text("text").notNull(),
    href: text("href").notNull(),
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("notifications_user_idx").on(t.userId, t.createdAt)],
);

/**
 * Weekly XP league groups (PRD §8.3): up to LEAGUE_GROUP_SIZE players of one tier in one ISO week
 * (Asia/Tashkent boundary). `size` is the member counter used to fill groups atomically. The week-end job
 * closes a group once `endsAt` has passed: ranks members, promotes / demotes and sets `closedAt`.
 */
export const leagueGroups = pgTable(
  "league_groups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    week: text("week").notNull(), // ISO week key, e.g. "2026-W49"
    tier: integer("tier").notNull(),
    size: integer("size").notNull().default(0),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("league_groups_week_idx").on(t.week, t.tier), index("league_groups_open_idx").on(t.closedAt, t.endsAt)],
);

/**
 * One row per (week, user) once the user earns XP that week: their group, weekly XP and the per-day
 * counter for the daily cap (`day` = Tashkent date of `dayXp`). Final rank / result are set at week end.
 */
export const leagueMembers = pgTable(
  "league_members",
  {
    week: text("week").notNull(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    groupId: uuid("group_id").notNull().references(() => leagueGroups.id, { onDelete: "cascade" }),
    tier: integer("tier").notNull(),
    xp: integer("xp").notNull().default(0),
    day: text("day").notNull(),
    dayXp: integer("day_xp").notNull().default(0),
    /** Last time XP was added (ties at week end go to whoever got there first). */
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    finalRank: integer("final_rank"),
    result: text("result", { enum: ["promoted", "demoted", "stayed"] }),
  },
  (t) => [primaryKey({ columns: [t.week, t.userId] }), index("league_members_group_idx").on(t.groupId, t.xp), index("league_members_user_idx").on(t.userId, t.week)],
);

// ---------- AI Notebook (PRD §6.7): notebooks, uploaded sources, text chunks + pgvector embeddings, generated quizzes ----------

/** Embedding size of OPENAI_EMBED_MODEL (text-embedding-3-small). Changing it needs a new column / re-embedding. */
export const EMBED_DIM = 1536;

export const notebooks = pgTable(
  "notebooks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    subjectId: text("subject_id").notNull(),
    color: text("color").notNull(),
    visibility: text("visibility", { enum: ["private", "friends", "public"] }).notNull().default("private"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("notebooks_owner_idx").on(t.ownerId, t.updatedAt), index("notebooks_visibility_idx").on(t.visibility, t.updatedAt)],
);

/**
 * One uploaded file or pasted text. `filePath` is relative to UPLOAD_DIR (null for pasted text, copies and
 * failed uploads). `sizeBytes` counts towards the owner's quota (file size, or UTF-8 bytes of pasted / copied text).
 */
export const notebookSources = pgTable(
  "notebook_sources",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    notebookId: uuid("notebook_id").notNull().references(() => notebooks.id, { onDelete: "cascade" }),
    ownerId: uuid("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    kind: text("kind", { enum: ["pdf", "docx", "text", "image"] }).notNull(),
    mime: text("mime").notNull(),
    sizeBytes: integer("size_bytes").notNull().default(0),
    filePath: text("file_path"),
    pages: integer("pages").notNull().default(0),
    chars: integer("chars").notNull().default(0),
    chunks: integer("chunks").notNull().default(0),
    status: text("status", { enum: ["processing", "ready", "error"] }).notNull().default("processing"),
    error: text("error"),
    included: boolean("included").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("notebook_sources_nb_idx").on(t.notebookId, t.createdAt), index("notebook_sources_owner_idx").on(t.ownerId)],
);

/** ~1200-char overlapping passages of a source. `embedding` is null when AI is off (keyword search is used then). */
export const notebookChunks = pgTable(
  "notebook_chunks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sourceId: uuid("source_id").notNull().references(() => notebookSources.id, { onDelete: "cascade" }),
    notebookId: uuid("notebook_id").notNull().references(() => notebooks.id, { onDelete: "cascade" }),
    idx: integer("idx").notNull(),
    page: integer("page"),
    text: text("text").notNull(),
    embedding: vector("embedding", { dimensions: EMBED_DIM }),
  },
  (t) => [
    index("notebook_chunks_source_idx").on(t.sourceId, t.idx),
    index("notebook_chunks_nb_idx").on(t.notebookId),
    index("notebook_chunks_embedding_idx").using("hnsw", t.embedding.op("vector_cosine_ops")),
  ],
);

/** A test generated from a notebook: full questions (AI-made from the sources, or bank questions offline). */
export const notebookQuizzes = pgTable(
  "notebook_quizzes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    notebookId: uuid("notebook_id").notNull().references(() => notebooks.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    source: text("source", { enum: ["ai", "bank", "mixed"] }).notNull(),
    level: text("level", { enum: ["easy", "medium", "hard"] }),
    questions: jsonb("questions").$type<Question[]>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("notebook_quizzes_nb_idx").on(t.notebookId, t.createdAt)],
);

// ---------- Communities (PRD §5.6): groups with roles, join requests, a feed, moderation, group-vs-group challenges ----------

export const communities = pgTable(
  "communities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    subjectId: text("subject_id").notNull(),
    region: text("region"),
    /** open = anyone joins at once; closed = join requests an admin accepts (feed hidden from non-members). */
    visibility: text("visibility", { enum: ["open", "closed"] }).notNull().default("open"),
    ownerId: uuid("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("communities_subject_idx").on(t.subjectId)],
);

/**
 * One row per (community, user): a member (role owner/admin/member), a pending join request, or a ban.
 * Leaving / kicking / declining deletes the row; a ban keeps it with status `banned` so the user can't re-join.
 */
export const communityMembers = pgTable(
  "community_members",
  {
    communityId: uuid("community_id").notNull().references(() => communities.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    role: text("role", { enum: ["owner", "admin", "member"] }).notNull().default("member"),
    status: text("status", { enum: ["member", "pending", "banned"] }).notNull().default("member"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.communityId, t.userId] }), index("community_members_user_idx").on(t.userId, t.status)],
);

/** Feed post. Kind `duel` carries a `/d/:code` challenge. Removed posts keep the row (`removedAt`) and leave the feed. */
export const communityPosts = pgTable(
  "community_posts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    communityId: uuid("community_id").notNull().references(() => communities.id, { onDelete: "cascade" }),
    authorId: uuid("author_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["post", "announcement", "duel"] }).notNull().default("post"),
    text: text("text").notNull(),
    challenge: jsonb("challenge").$type<ChatChallenge>(),
    removedAt: timestamp("removed_at", { withTimezone: true }),
    removedBy: uuid("removed_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("community_posts_feed_idx").on(t.communityId, t.createdAt)],
);

export const communityComments = pgTable(
  "community_comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    postId: uuid("post_id").notNull().references(() => communityPosts.id, { onDelete: "cascade" }),
    authorId: uuid("author_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    removedAt: timestamp("removed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("community_comments_post_idx").on(t.postId, t.createdAt)],
);

/** A user's reactions on a post (one row per code; toggled). */
export const communityReactions = pgTable(
  "community_reactions",
  {
    postId: uuid("post_id").notNull().references(() => communityPosts.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    code: text("code", { enum: ["like", "fire", "clap", "idea"] }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.postId, t.userId, t.code] })],
);

/** Group-vs-group (5×5) challenge between two communities: sent by an admin of `fromId`, answered by an admin of `toId`. */
export const communityBattles = pgTable(
  "community_battles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    fromId: uuid("from_id").notNull().references(() => communities.id, { onDelete: "cascade" }),
    toId: uuid("to_id").notNull().references(() => communities.id, { onDelete: "cascade" }),
    subjectId: text("subject_id").notNull(),
    status: text("status", { enum: ["pending", "accepted", "declined", "cancelled"] }).notNull().default("pending"),
    createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "cascade" }),
    decidedBy: uuid("decided_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (t) => [index("community_battles_from_idx").on(t.fromId, t.createdAt), index("community_battles_to_idx").on(t.toId, t.createdAt)],
);

// Study rooms + LiveKit (src/db/schema-rooms.ts)
export * from "./schema-rooms.js";

// Teacher classes + assignments (src/db/schema-teacher.ts)
export * from "./schema-teacher.js";

// Tournaments (src/db/schema-tournaments.ts)
export * from "./schema-tournaments.js";

// Moderation: sanctions (warn / ban), audit log, anti-cheat flag reviews (src/db/schema-moderation.ts)
export * from "./schema-moderation.js";

// Email + password login: verified credentials + emailed verify/reset tokens (src/db/schema-email.ts)
export * from "./schema-email.js";

/** Finished Live Quiz sessions (src/livequiz/): who played, final scores. Live state itself is in memory. */
export const liveQuizzes = pgTable(
  "live_quizzes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pin: text("pin").notNull(),
    hostId: uuid("host_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    subjectId: text("subject_id").notNull(),
    questionIds: jsonb("question_ids").$type<string[]>().notNull(),
    players: jsonb("players").$type<{ userId: string; nickname: string; score: number; rank: number; correct: number }[]>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("live_quizzes_host_idx").on(t.hostId, t.endedAt)],
);
