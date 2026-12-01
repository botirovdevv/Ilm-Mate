// Tournaments: arena / swiss / knockout events played with live duels (src/tournaments/).
// Re-exported from schema.ts so drizzle-kit and `db.query` see these tables.
import { boolean, index, integer, jsonb, pgTable, primaryKey, real, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { communities, duels, users } from "./schema.js";
import { classes } from "./schema-teacher.js";

export const tournaments = pgTable(
  "tournaments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    format: text("format", { enum: ["arena", "swiss", "knockout"] }).notNull(),
    subjectId: text("subject_id").notNull(),
    mode: text("mode", { enum: ["bullet", "blitz", "rapid"] }).notNull(),
    rated: boolean("rated").notNull().default(true),
    status: text("status", { enum: ["upcoming", "live", "finished", "cancelled"] }).notNull().default("upcoming"),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    /** Arena: playing time. Swiss / knockout: an estimate shown in the UI. */
    durationMin: integer("duration_min").notNull(),
    /** Swiss: planned rounds (capped to players − 1 at start). Knockout: set at start (log2 of the bracket). */
    rounds: integer("rounds").notNull().default(0),
    currentRound: integer("current_round").notNull().default(0),
    minRating: integer("min_rating"),
    maxRating: integer("max_rating"),
    maxPlayers: integer("max_players"),
    /** Community tournament: only its members can join; its admins manage it. */
    communityId: uuid("community_id").references(() => communities.id, { onDelete: "cascade" }),
    /** Class tournament (teacher's "Sinf turniri"): only the class's students (and its teacher) can join. */
    classId: uuid("class_id").references(() => classes.id, { onDelete: "cascade" }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    organizer: text("organizer").notNull(),
    prize: text("prize"),
    /** Prize XP for places 1, 2, 3… (granted through awardXp at the end). */
    prizeXp: jsonb("prize_xp").$type<number[]>().notNull().default([300, 200, 100]),
    remindedAt: timestamp("reminded_at", { withTimezone: true }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("tournaments_status_idx").on(t.status, t.startsAt), index("tournaments_community_idx").on(t.communityId)],
);

export const tournamentPlayers = pgTable(
  "tournament_players",
  {
    tournamentId: uuid("tournament_id").notNull().references(() => tournaments.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** Rating in the tournament's subject + mode when registering (seeding, rating limits). */
    rating: integer("rating").notNull(),
    points: real("points").notNull().default(0),
    games: integer("games").notNull().default(0),
    wins: integer("wins").notNull().default(0),
    draws: integer("draws").notNull().default(0),
    losses: integer("losses").notNull().default(0),
    /** Arena: consecutive wins (2+ = fire, points doubled). */
    streak: integer("streak").notNull().default(0),
    byes: integer("byes").notNull().default(0),
    /** Knockout seed (1 = best), set at start. */
    seed: integer("seed"),
    /** Knockout: round in which the player lost (null = still in / champion). */
    eliminatedRound: integer("eliminated_round"),
    /** Arena: paused (not paired). Swiss / knockout: withdrew (not paired again; knockout forfeits). */
    withdrawn: boolean("withdrawn").notNull().default(false),
    lastOpponentId: uuid("last_opponent_id"),
    rank: integer("rank"),
    prizeXp: integer("prize_xp").notNull().default(0),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tournamentId, t.userId] }), index("tournament_players_user_idx").on(t.userId)],
);

/** One game (a live duel) or a bye / forfeit. Knockout matches are all games with the same round + slot. */
export const tournamentGames = pgTable(
  "tournament_games",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tournamentId: uuid("tournament_id").notNull().references(() => tournaments.id, { onDelete: "cascade" }),
    round: integer("round").notNull().default(0),
    slot: integer("slot").notNull().default(0),
    aId: uuid("a_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** null = bye. */
    bId: uuid("b_id").references(() => users.id, { onDelete: "cascade" }),
    duelId: uuid("duel_id").references(() => duels.id, { onDelete: "set null" }),
    status: text("status", { enum: ["pending", "playing", "done"] }).notNull().default("pending"),
    /** a / b won, draw, bye (a gets it), void (no result: server restart / tournament ended), double_forfeit (nobody came). */
    result: text("result", { enum: ["a", "b", "draw", "bye", "void", "double_forfeit"] }),
    forfeit: boolean("forfeit").notNull().default(false),
    scoreA: real("score_a"),
    scoreB: real("score_b"),
    /** Tournament points this game gave each side (arena fire doubles them). */
    pointsA: real("points_a").notNull().default(0),
    pointsB: real("points_b").notNull().default(0),
    fireA: boolean("fire_a").notNull().default(false),
    fireB: boolean("fire_b").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    endedAt: timestamp("ended_at", { withTimezone: true }),
  },
  (t) => [index("tournament_games_t_idx").on(t.tournamentId, t.round, t.slot), index("tournament_games_duel_idx").on(t.duelId)],
);
