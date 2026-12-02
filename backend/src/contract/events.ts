// Shared with frontend/src/lib/types/events.ts — keep both copies identical.
// Real-time contract — PRD §9.3. Channel `duel:<id>`.
// This file is the single source of truth agreed with the backend.

import type { DifficultyLabel, DuelMode, PlayerSummary, PublicQuestion, Question, QuestionOrigin } from "./domain.js";

export interface QueueJoinPayload {
  subjectId: string;
  mode: DuelMode;
  rated: boolean;
  language: string;
  /** Skip matchmaking and play the bot immediately (always unrated, PRD §4.1.6). */
  vsBot?: boolean;
}

export interface MatchFoundPayload {
  duelId: string;
  mode: DuelMode;
  subjectId: string;
  rated: boolean;
  totalQuestions: number;
  me: PlayerSummary;
  opponent: PlayerSummary;
}

export interface CountdownPayload {
  seconds: number;
}

export interface QuestionShowPayload {
  index: number; // 0-based
  question: PublicQuestion;
  /** Server epoch ms when the question closes — the only clock we trust. */
  deadline: number;
  serverNow: number;
}

export interface AnswerSubmitPayload {
  questionId: string;
  answer: string[];
  confident: boolean;
}

export interface OpponentAnsweredPayload {
  index: number;
  /** Whether the opponent got question `index` right (never which option they picked). */
  isCorrect?: boolean;
  /** The opponent's running score after this answer. */
  score?: number;
}

export interface PlayerQuestionResult {
  answer: string[] | null;
  isCorrect: boolean;
  timeMs: number;
  confident: boolean;
  points: number;
}

export interface QuestionResultPayload {
  index: number;
  correctAnswer: string[];
  me: PlayerQuestionResult;
  /** null while the opponent has not answered this question yet (players move at their own pace);
   *  their result then arrives later in `opponent.answered`. */
  opponent: PlayerQuestionResult | null;
  score: { me: number; opponent: number };
}

export type ReactionCode = "hi" | "wow" | "fire" | "gl" | "thanks" | "gg";

export interface ReactionPayload {
  from: "me" | "opponent";
  code: ReactionCode;
}

export type DuelOutcome = "win" | "loss" | "draw";

export interface DuelEndPayload {
  duelId: string;
  outcome: DuelOutcome;
  /** timeout: a daily duel decided because a player let their deadline pass without playing. */
  reason: "completed" | "resign" | "disconnect" | "timeout";
  score: { me: number; opponent: number };
  totalTimeMs: { me: number; opponent: number };
  rating: { before: number; after: number; delta: number };
  xp: number;
  /** Anti-cheat signals (PRD §4.11), computed at duel end. Flags a result for review; never changes it. */
  integrity?: { me: IntegrityFlag; opponent: IntegrityFlag };
}

export type IntegrityReason = "fast_correct" | "accuracy_vs_rating" | "tab_switches";

export interface IntegrityFlag {
  suspicious: boolean;
  reasons: IntegrityReason[];
}

// ---------- Rematch (after `duel.end`) ----------
// Either player sends `rematch.request`; the other gets `rematch.offered` and answers with
// `rematch.accept` / `rematch.decline`. On accept (or when both requested) the server starts a new
// duel and sends `match.found` to both. Vs a bot the bot accepts at once. Offers expire 2 min after the duel.

export interface RematchPayload {
  /** The duel that just ended. */
  duelId: string;
}

export interface RematchOfferedPayload {
  duelId: string;
  from: PlayerSummary;
}

export interface RematchDeclinedPayload {
  duelId: string;
  reason: "declined" | "expired" | "unavailable";
}

// ---------- Friend challenge via link `/d/:code` ----------
// REST: POST /api/challenges {subjectId, mode, rated} → ChallengeInfo; GET /api/challenges/:code → ChallengeInfo.
// The challenger opens the duel page and sends `challenge.wait`; the friend sends `challenge.accept`;
// both then receive `match.found`. Failures come back as `challenge.error`.

export type ChallengeStatus = "open" | "accepted" | "expired" | "cancelled";

export interface ChallengeInfo {
  code: string;
  subjectId: string;
  mode: DuelMode;
  rated: boolean;
  totalQuestions: number;
  status: ChallengeStatus;
  /** Epoch ms. */
  expiresAt: number;
  from: PlayerSummary;
  /** True when the viewer created this challenge. */
  isMine: boolean;
}

export interface ChallengeCodePayload {
  code: string;
}

export type ChallengeErrorReason = "not_found" | "expired" | "used" | "cancelled" | "own" | "not_owner" | "host_offline" | "busy";

export interface ChallengeErrorPayload {
  code: string;
  reason: ChallengeErrorReason;
}

// ---------- Daily (async) duels — REST /api/daily ----------
// Both players answer the same question set on their own schedule, each before their own deadline
// (24 h after joining). The server serves one question at a time with its own per-question timer
// (POST /daily/:id/next), scores answers (POST /daily/:id/answer) and settles the duel when both
// seats are done or time runs out. Correct answers stay hidden until the duel is finished; the
// finished duel is a normal DuelRecord (GET /api/duels/:id) for the Result / Review screens.

/** me: I still have questions to play; opponent: I'm done, they aren't; waiting: random seek with no opponent yet; done: finished or aborted. */
export type DailyTurn = "me" | "opponent" | "waiting" | "done";
export type DailyStatus = "waiting" | "active" | "finished" | "aborted";

export interface DailyDuelInfo {
  duelId: string;
  subjectId: string;
  rated: boolean;
  status: DailyStatus;
  turn: DailyTurn;
  totalQuestions: number;
  secondsPerQuestion: number;
  me: PlayerSummary;
  /** null while a random seek has no opponent. */
  opponent: PlayerSummary | null;
  /** Questions closed (answered or timed out) per side. */
  progress: { me: number; opponent: number };
  /** My score once I've finished my set (null before). */
  myScore: number | null;
  /** Opponent's score, revealed only when the duel is finished. */
  opponentScore: number | null;
  /** Epoch ms: my deadline while I still play, otherwise the opponent's (null when done / no opponent). */
  deadline: number | null;
  createdAt: number;
  /** Set when status is finished. */
  outcome?: DuelOutcome;
  /** finished: completed / resign / timeout; aborted: declined / expired. */
  reason?: string;
  /**
   * Only while turn = "opponent" and the opponent is a human: epoch ms from which I can send a reminder
   * (POST /daily/:id/remind, once per 6 h per duel); ≤ now means "available now". null otherwise.
   */
  remindAt: number | null;
}

export interface DailyCreatePayload {
  subjectId: string;
  /** Opponent username; omitted = random opponent (joins an open seek or creates one). */
  opponent?: string;
  rated?: boolean;
}

/** POST /daily/:id/next — the open question (same one again on refresh), or done. */
export type DailyNextResponse =
  | ({ done: false; total: number; confidenceLeft: number } & QuestionShowPayload)
  | { done: true; duel: DailyDuelInfo };

/** POST /daily/:id/answer — correctness is not revealed until the duel is finished. */
export interface DailyAnswerResponse {
  index: number;
  /** True when the answer arrived after the question's deadline and was recorded as a timeout. */
  late: boolean;
  /** True when this was my last question. */
  done: boolean;
  duel: DailyDuelInfo;
}

// ---------- Direct messages & notifications (social layer) ----------
// REST: GET /api/messages (conversations), GET /api/messages/:peer?before=&limit= (history, oldest → newest),
// POST /api/messages/:peer (send), POST /api/messages/:peer/read; GET /api/notifications, POST /api/notifications/read;
// GET /api/unread. Real-time: the server pushes `message.new` to both sides (all tabs), `message.read` when a side
// reads a conversation, and `notification.new` for every new notification. Sending is REST only.

/** Challenge carried by a `duel_invite` message: open `/d/:code` to accept. */
export interface ChatChallenge {
  code: string;
  subjectId: string;
  mode: DuelMode;
  rated: boolean;
  /** Epoch ms. */
  expiresAt: number;
}

export type ChatMessageKind = "text" | "duel_invite";

export interface ChatMessage {
  id: string;
  conversationId: string;
  /** Sender user id. */
  from: string;
  /** Recipient user id. */
  to: string;
  kind: ChatMessageKind;
  text: string;
  challenge?: ChatChallenge;
  /** Epoch ms. */
  at: number;
}

export interface MessagesReadPayload {
  conversationId: string;
  /** Who read the conversation. */
  readerId: string;
  /** The other side of the conversation. */
  peerId: string;
  /** Epoch ms of the read marker. */
  at: number;
}

/**
 * daily_turn: a daily duel was created against me / my seek got an opponent / the opponent finished their set /
 * the opponent sent a reminder (→ `/daily-duels`). league: week-end promotion / demotion / stay (→ `/league`).
 * community: join request (to admins) / request accepted / @mention / comment on my post / group-vs-group challenge
 * (→ `/c/:slug`).
 */
export type NotificationKind =
  | "friend_request"
  | "friend_accepted"
  | "duel_invite"
  | "rematch_missed"
  | "duel_result"
  | "daily_turn"
  | "league"
  | "community"
  | "assignment"
  | "tournament"
  | "moderation"
  | "class_duel";

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  text: string;
  /** App path without locale, e.g. `/d/ABC123`, `/friends?tab=requests`. */
  href: string;
  /** Epoch ms. */
  at: number;
  read: boolean;
  actor?: { id: string; username: string; name: string; avatarColor: string };
}

// ---------- Weekly XP leagues (PRD §8.3) — REST /api/leagues ----------
// XP earned in a week (Monday 00:00 – Sunday 24:00, Asia/Tashkent) counts for the league. A player joins a
// group of up to 30 players of their tier with their first XP of the week. At week end the top of each group
// moves one tier up, the bottom one tier down (7 up / 5 down in a full group, scaled for smaller groups).
// Players with no XP that week keep their tier. Daily XP is capped (1000). XP never affects rating.

export type LeagueZone = "promote" | "stay" | "demote";
export type LeagueResult = "promoted" | "demoted" | "stayed";

export interface LeagueRow {
  rank: number;
  user: { id: string; username: string; name: string; avatarColor: string };
  xp: number;
  zone: LeagueZone;
  isMe: boolean;
}

/** GET /leagues/me — my current week. */
export interface LeagueStanding {
  /** ISO week key, e.g. "2026-W49". */
  week: string;
  /** Epoch ms of the week start / end (Tashkent Monday 00:00). */
  startsAt: number;
  endsAt: number;
  /** 0 = lowest. */
  tier: number;
  tierName: string;
  /** All tier names, lowest first. */
  tiers: string[];
  /** null until I earn XP this week (then I'm placed in a group). */
  groupId: string | null;
  /** Max players per group. */
  capacity: number;
  /** For the current group size: ranks 1..promoteCount go up, the last demoteCount go down. */
  promoteCount: number;
  demoteCount: number;
  myRank: number | null;
  myXp: number;
  /** XP earned today (Tashkent day) and the daily cap. */
  todayXp: number;
  dailyCap: number;
  rows: LeagueRow[];
  /** My most recent finished week, if any (for a "you were promoted" banner). */
  lastResult: LeagueHistoryItem | null;
}

/** GET /leagues/history — my finished weeks, newest first. */
export interface LeagueHistoryItem {
  week: string;
  tier: number;
  tierName: string;
  rank: number;
  groupSize: number;
  xp: number;
  result: LeagueResult;
  /** Tier after the week. */
  newTier: number;
  newTierName: string;
  /** Epoch ms when the week ended. */
  endedAt: number;
}

// ---------- AI Notebook (PRD §6.7) — REST /notebooks ----------

export type NotebookVisibility = "private" | "friends" | "public";
export type NotebookSourceKind = "pdf" | "docx" | "text" | "image";
export type NotebookSourceStatus = "processing" | "ready" | "error";

export interface NotebookSourceInfo {
  id: string;
  name: string;
  kind: NotebookSourceKind;
  mime: string;
  sizeBytes: number;
  pages: number;
  /** Extracted characters. */
  chars: number;
  chunks: number;
  status: NotebookSourceStatus;
  /** Why extraction failed (Uzbek, shown to the user) when status = "error". */
  error: string | null;
  /** Used by chat / quiz ("Hisobga olish" checkbox). */
  included: boolean;
  createdAt: number;
}

export interface NotebookQuizInfo {
  id: string;
  title: string;
  /** "ai" = generated from the notebook's sources; "bank" = platform questions of the subject (no AI key / AI failed);
   *  "mixed" = AI questions topped up with bank questions because the model returned fewer than asked. */
  source: "ai" | "bank" | "mixed";
  level: DifficultyLabel | null;
  questions: Question[];
  createdAt: number;
}

export interface NotebookOwner {
  id: string;
  username: string;
  name: string;
  avatarColor: string;
}

export interface NotebookInfo {
  id: string;
  title: string;
  subjectId: string;
  color: string;
  visibility: NotebookVisibility;
  owner: NotebookOwner;
  isMine: boolean;
  /** Oldest first (the 1-based position is the citation number shown in the UI). */
  sources: NotebookSourceInfo[];
  /** Newest first. */
  quizzes: NotebookQuizInfo[];
  createdAt: number;
  updatedAt: number;
}

/** GET /notebooks/usage */
export interface NotebookUsage {
  usedBytes: number;
  quotaBytes: number;
  maxFileBytes: number;
  maxSources: number;
}

export type NotebookAskKind = "plain" | "simple" | "example" | "steps" | "formulas";

/** POST /notebooks/:id/ask */
export interface NotebookAskPayload {
  question: string;
  kind?: NotebookAskKind;
  /** "Ustoz" mode: guide with a question instead of giving the answer. */
  tutor?: boolean;
}

/** A retrieved passage the answer is grounded in. */
export interface NotebookCitation {
  /** Citation number used by `NotebookAnswerPart.cite` (1-based, per answer). */
  n: number;
  sourceId: string;
  sourceName: string;
  chunkId: string;
  page: number | null;
  excerpt: string;
  score: number;
}

export interface NotebookAnswerPart {
  text: string;
  /** `NotebookCitation.n` this part is grounded in. */
  cite?: number;
}

export interface NotebookAnswer {
  parts: NotebookAnswerPart[];
  citations: NotebookCitation[];
  /** "ai" = OpenAI answer; "fallback" = deterministic answer listing the best passages. */
  source: "ai" | "fallback";
  /** How passages were found: embeddings (pgvector) or keyword match. */
  retrieval: "vector" | "keyword" | "none";
}

/** POST /notebooks/:id/quiz → NotebookQuizInfo (same `source` / `questions` as POST /ai/quiz, stored on the notebook). */
export interface NotebookQuizPayload {
  count: number;
  level?: DifficultyLabel;
}

// ---------- Communities (PRD §5.6) — REST /api/communities ----------
// Open communities: anyone joins at once and anyone can read the feed. Closed: join requests that an admin
// accepts; the feed is members-only. Roles: owner (one, can't leave) > admin > member. Admins accept / decline
// requests, remove posts and comments, kick and ban members; the owner also promotes / demotes admins.

export type CommunityVisibility = "open" | "closed";
export type CommunityRole = "owner" | "admin" | "member";
/** The viewer's relation to a community. */
export type CommunityMyStatus = "none" | "pending" | "member" | "banned";

export interface CommunityUser {
  id: string;
  username: string;
  name: string;
  avatarColor: string;
}

export interface CommunityInfo {
  id: string;
  slug: string;
  name: string;
  description: string;
  subjectId: string;
  region: string | null;
  visibility: CommunityVisibility;
  memberCount: number;
  /** Average blitz rating of the members in the community's subject (0 with no members). */
  rating: number;
  owner: CommunityUser;
  myStatus: CommunityMyStatus;
  myRole: CommunityRole | null;
  /** Pending join requests (admins only; 0 for everyone else). */
  pendingCount: number;
  /** Epoch ms. */
  createdAt: number;
}

/** POST /communities */
export interface CommunityCreatePayload {
  name: string;
  description?: string;
  subjectId: string;
  region?: string;
  visibility?: CommunityVisibility;
}

export interface CommunityMember {
  user: CommunityUser;
  role: CommunityRole;
  status: "member" | "pending" | "banned";
  /** Epoch ms: joined / requested / banned. */
  since: number;
}

/** GET /communities/:slug/leaderboard?sort=rating|weekly */
export interface CommunityLeaderRow {
  rank: number;
  user: CommunityUser;
  role: CommunityRole;
  /** Blitz rating in the community's subject. */
  rating: number;
  games: number;
  /** XP earned in the current league week. */
  weeklyXp: number;
  isMe: boolean;
}

export type CommunityPostKind = "post" | "announcement" | "duel";
export type CommunityReactionCode = "like" | "fire" | "clap" | "idea";

export interface CommunityPost {
  id: string;
  communityId: string;
  author: CommunityUser;
  kind: CommunityPostKind;
  text: string;
  /** kind `duel`: open `/d/:code` to accept (any member). */
  challenge?: ChatChallenge;
  reactions: Record<CommunityReactionCode, number>;
  myReactions: CommunityReactionCode[];
  commentCount: number;
  /** The viewer may remove it (author or admin). */
  canDelete: boolean;
  /** Epoch ms. */
  at: number;
}

export interface CommunityPostsPage {
  items: CommunityPost[];
  hasMore: boolean;
}

export interface CommunityComment {
  id: string;
  postId: string;
  author: CommunityUser;
  text: string;
  canDelete: boolean;
  /** Epoch ms. */
  at: number;
}

export type CommunityBattleStatus = "pending" | "accepted" | "declined" | "cancelled";

/** Group-vs-group (5×5) challenge, seen from the community in the request path. */
export interface CommunityBattle {
  id: string;
  from: { slug: string; name: string };
  to: { slug: string; name: string };
  subjectId: string;
  status: CommunityBattleStatus;
  /** true when the other community sent it to this one. */
  incoming: boolean;
  /** Epoch ms. */
  createdAt: number;
}

// ---------- Study rooms (PRD §7) — REST /api/rooms, media on LiveKit ----------
// Join/leave/chat/moderation are REST. The server pushes `room.updated` (RoomInfo from the receiver's view) to every
// member in the room whenever members, roles, live (LiveKit) presence or room settings change, `room.message` for
// chat, and `room.kicked` to a removed member. Media: POST /rooms/:code/token → LiveKit JWT (grants per role).

export type RoomType = "focus" | "lesson" | "quiz" | "coop" | "free";
export type RoomVisibility = "public" | "private";
export type RoomRole = "host" | "moderator" | "member";
/** scheduled = has a future start time; open = can be joined; closed = closed by the host. */
export type RoomStatus = "scheduled" | "open" | "closed";
export type RoomMediaSource = "camera" | "microphone" | "screen_share" | "screen_share_audio";

export interface RoomUser {
  id: string;
  username: string;
  name: string;
  avatarColor: string;
}

export interface RoomMemberInfo extends RoomUser {
  role: RoomRole;
  /** Connected to the LiveKit call right now. */
  live: boolean;
  /** Epoch ms. */
  joinedAt: number;
}

export interface RoomInfo {
  id: string;
  /** 6-char code, used in `/rooms/:code` and to join private rooms. */
  code: string;
  name: string;
  type: RoomType;
  subjectId: string;
  topic: string | null;
  visibility: RoomVisibility;
  /** Public rooms by minors wait for a moderator (`pending`) before they are listed; `rejected` = stays unlisted. */
  approval: "approved" | "pending" | "rejected";
  capacity: number;
  /** Epoch ms or null. */
  scheduledAt: number | null;
  status: RoomStatus;
  host: RoomUser;
  /** Members currently in the room (host first, then moderators, then by join time). */
  members: RoomMemberInfo[];
  memberCount: number;
  /** Members connected to audio/video. */
  liveCount: number;
  /** My role while I am in the room; null when I am not in it. */
  myRole: RoomRole | null;
  createdAt: number;
}

/** POST /rooms */
export interface RoomCreatePayload {
  name: string;
  type: RoomType;
  subjectId: string;
  topic?: string;
  visibility?: RoomVisibility;
  /** 2–50, default 10. */
  capacity?: number;
  /** Epoch ms; optional future start. */
  scheduledAt?: number | null;
}

/** POST /rooms/:code/members/:userId — promote/demote: host only; kick/mute: host or moderator (not on host/moderators). */
export interface RoomModeratePayload {
  action: "promote" | "demote" | "kick" | "mute";
}

export interface RoomMessage {
  id: string;
  roomId: string;
  code: string;
  from: RoomUser;
  text: string;
  /** Epoch ms. */
  at: number;
}

/** POST /rooms/:code/token */
export interface RoomTokenResponse {
  /** LiveKit signaling URL (wss://…). */
  url: string;
  token: string;
  /** LiveKit participant identity = user id. */
  identity: string;
  role: RoomRole;
  canPublishSources: RoomMediaSource[];
  /** Epoch ms. */
  expiresAt: number;
}

/** GET /rooms/config — media is off (rooms + chat only) when `livekit` is false. */
export interface RoomsConfig {
  livekit: boolean;
  url: string | null;
}

export interface RoomKickedPayload {
  roomId: string;
  code: string;
}

export interface ServerToClientEvents {
  "match.found": (p: MatchFoundPayload) => void;
  "duel.countdown": (p: CountdownPayload) => void;
  "question.show": (p: QuestionShowPayload) => void;
  "opponent.answered": (p: OpponentAnsweredPayload) => void;
  "question.result": (p: QuestionResultPayload) => void;
  "reaction.send": (p: ReactionPayload) => void;
  "duel.end": (p: DuelEndPayload) => void;
  "player.disconnected": (p: { waitSeconds: number }) => void;
  "player.reconnected": () => void;
  "rematch.offered": (p: RematchOfferedPayload) => void;
  "rematch.declined": (p: RematchDeclinedPayload) => void;
  "challenge.error": (p: ChallengeErrorPayload) => void;
  "message.new": (p: ChatMessage) => void;
  "message.read": (p: MessagesReadPayload) => void;
  "notification.new": (p: AppNotification) => void;
  "room.updated": (p: RoomInfo) => void;
  "room.message": (p: RoomMessage) => void;
  "room.kicked": (p: RoomKickedPayload) => void;
}

export interface ClientToServerEvents {
  "queue.join": (p: QueueJoinPayload) => void;
  "queue.leave": () => void;
  "answer.submit": (p: AnswerSubmitPayload) => void;
  "reaction.send": (p: { code: ReactionCode }) => void;
  "client.focus_lost": (p: { at: number }) => void;
  "duel.resign": () => void;
  "rematch.request": (p: RematchPayload) => void;
  "rematch.accept": (p: RematchPayload) => void;
  "rematch.decline": (p: RematchPayload) => void;
  "challenge.wait": (p: ChallengeCodePayload) => void;
  "challenge.accept": (p: ChallengeCodePayload) => void;
}

// ---------- Teacher classes & assignments (PRD §8.8) — REST /api/teacher, /api/classes, /api/assignments ----------
// A teacher (users.role teacher / moderator / admin; a student switches it on with POST /teacher/enable) creates
// classes; students join with the 6-char code. An assignment is a question set (bank picks or a snapshot of a
// notebook quiz) with a due date, an attempt limit and an optional per-attempt time limit. The server serves one
// question at a time, owns the attempt deadline and scores answers; correct answers are revealed once the student
// has no attempts left or the due date has passed. `assignment` notifications: new assignment, due soon, graded,
// and (to the teacher) the due-date summary.

export type ClassRole = "teacher" | "student";

export interface ClassUser {
  id: string;
  username: string;
  name: string;
  avatarColor: string;
}

export interface ClassInfo {
  id: string;
  name: string;
  subjectId: string;
  /** 6-char join code. */
  code: string;
  teacher: ClassUser;
  myRole: ClassRole;
  studentCount: number;
  assignmentCount: number;
  /** Student: open assignments I can still start or finish. Teacher: open (not yet due) assignments. */
  todoCount: number;
  createdAt: number;
}

/** POST /classes */
export interface ClassCreatePayload {
  name: string;
  subjectId: string;
}

/** GET /classes/:id/students (teacher). */
export interface ClassStudent {
  user: ClassUser;
  joinedAt: number;
  /** Blitz rating in the class subject. */
  rating: number;
  /** % correct over the student's finished attempts in this class; null before any answer. */
  accuracy: number | null;
  /** Mean of the best score (%) per attempted assignment; null if none. */
  avgScore: number | null;
  /** Assignments with at least one finished attempt. */
  completed: number;
  /** Epoch ms of the last activity (attempt or app), null if unknown. */
  lastActive: number | null;
  /** Topic with the lowest accuracy (≥ 2 answers); null without enough data. */
  weakestTopic: string | null;
}

export type AssignmentSource = "bank" | "notebook";

/** The student's own progress on an assignment. */
export interface AssignmentMine {
  attemptsUsed: number;
  /** Best finished attempt, % (null before the first finished attempt). */
  best: number | null;
  inProgress: boolean;
  /** A new attempt can be started now (attempts left and not past due). */
  canStart: boolean;
}

export interface AssignmentInfo {
  id: string;
  classId: string;
  className: string;
  subjectId: string;
  title: string;
  topic: string;
  source: AssignmentSource;
  questionCount: number;
  /** Epoch ms. */
  dueAt: number;
  maxAttempts: number;
  /** Per-attempt time limit; null = until the due date. */
  timeLimitSec: number | null;
  createdAt: number;
  /** The due date has passed: no new attempts. */
  closed: boolean;
  studentCount: number;
  /** Current students with at least one finished attempt. */
  doneCount: number;
  /** Mean best score (%) of those students; null if none. */
  avgScore: number | null;
  /** Teacher only: students without a finished attempt. */
  missing?: ClassUser[];
  /** Student only. */
  my?: AssignmentMine;
}

/** POST /classes/:id/assignments — exactly one of `questionIds` (bank) / `notebookQuizId` (my notebook's quiz). */
export interface AssignmentCreatePayload {
  title: string;
  topic?: string;
  questionIds?: string[];
  notebookQuizId?: string;
  /** Epoch ms, in the future. */
  dueAt: number;
  /** 1–10, default 1. */
  maxAttempts?: number;
  /** 60–10800 s, null/omitted = no limit. */
  timeLimitSec?: number | null;
}

export interface AttemptItem {
  index: number;
  questionId: string;
  stem: string;
  topic: string;
  options: PublicQuestion["options"];
  /** null = not answered in time. */
  answer: string[] | null;
  correct: boolean;
  timeMs: number;
  /** Only when `revealed`. */
  correctAnswer?: string[];
  explanation?: string;
}

export interface AttemptResult {
  attemptId: string;
  assignmentId: string;
  /** 1-based attempt number. */
  number: number;
  correct: number;
  total: number;
  /** 0–100. */
  percent: number;
  startedAt: number;
  finishedAt: number;
  reason: "completed" | "timeout";
  /** Correct answers + explanations are included (no attempts left or past due). */
  revealed: boolean;
  items: AttemptItem[];
  /** Best % over my finished attempts. */
  best: number;
  attemptsLeft: number;
}

/** POST /assignments/:id/start (new attempt or resume) and /next (current attempt). */
export type AssignmentNextResponse =
  | {
      done: false;
      attemptId: string;
      number: number;
      index: number;
      total: number;
      question: PublicQuestion;
      /** Epoch ms: the attempt's deadline (time limit or due date). */
      deadline: number;
      /** Total ms of the attempt window (for the time bar). */
      windowMs: number;
      serverNow: number;
    }
  | { done: true; result: AttemptResult };

export interface AssignmentAnswerPayload {
  questionId: string;
  answer: string[];
}

/** POST /assignments/:id/answer — correctness of single answers is shown only in the final result. */
export interface AssignmentAnswerResponse {
  index: number;
  /** Arrived after the attempt deadline: the attempt was closed as a timeout. */
  late: boolean;
  done: boolean;
  result?: AttemptResult;
}

/** GET /assignments/:id/results (teacher): one row per current student. */
export interface AssignmentStudentResult {
  user: ClassUser;
  attempts: number;
  best: number | null;
  lastAt: number | null;
  inProgress: boolean;
}

export interface ClassTopicStat {
  topic: string;
  answered: number;
  correct: number;
  /** 0–100. */
  accuracy: number;
}

/** GET /classes/:id/analytics (teacher). Answers of current students' finished attempts. */
export interface ClassAnalytics {
  studentCount: number;
  assignmentCount: number;
  /** Finished (student, assignment) pairs / all pairs, %. */
  donePct: number;
  avgScore: number | null;
  /** Lowest accuracy first. */
  topics: ClassTopicStat[];
  /** Topics under 60 % with ≥ 3 answers. */
  weakTopics: string[];
  hardest: { questionId: string; stem: string; topic: string; answered: number; wrongPct: number }[];
  /** 100-point blitz rating bands (1000 … 1800, clamped). */
  ratingBands: { band: number; count: number }[];
  assignments: { id: string; title: string; doneCount: number; avgScore: number | null }[];
}

/** GET /classes/:id/leaderboard — students by points (sum of best % per assignment), then rating. */
export interface ClassLeaderRow {
  rank: number;
  user: ClassUser;
  points: number;
  completed: number;
  avgScore: number | null;
  rating: number;
  weeklyXp: number;
  isMe: boolean;
}

/** POST /classes/:id/duel — challenge a classmate (or the teacher a student): a /d/:code link + duel_invite notification. */
export interface ClassDuelPayload {
  /** User id or username of a class member / the teacher. */
  opponent: string;
  mode: DuelMode;
  rated?: boolean;
}

// ---------- Tournaments — REST /api/tournaments + live events ----------
// Formats: arena (pair as soon as two players are free for `durationMin`; win 2, draw 1, after 2 wins in a row
// points are doubled = fire), swiss (`rounds` rounds, similar scores paired, no rematches, bye = 1; win 1, draw ½),
// knockout (seeded bracket, loser out; final = best of 3). Every game is a live duel (`source: "tournament"`).
// Notification kind `tournament` (→ `/t/:id`): starting soon / started / round paired / results / cancelled.

export type TournamentFormat = "arena" | "swiss" | "knockout";
export type TournamentStatus = "upcoming" | "live" | "finished" | "cancelled";
/** Why the viewer can't join: closed (started / finished), rating outside the limits, full, community members only. */
export type TournamentJoinBlock = "closed" | "rating_low" | "rating_high" | "full" | "members_only";

export interface TournamentUser {
  id: string;
  username: string;
  name: string;
  avatarColor: string;
  /** Rating in the tournament's subject + mode (at registration). */
  rating: number;
}

export interface TournamentInfo {
  id: string;
  name: string;
  description: string;
  format: TournamentFormat;
  subjectId: string;
  mode: DuelMode;
  rated: boolean;
  status: TournamentStatus;
  /** Epoch ms. */
  startsAt: number;
  /** Arena: end of play. Swiss / knockout: estimate (or the real end once finished). */
  endsAt: number;
  durationMin: number;
  /** Swiss: planned rounds. Knockout: bracket rounds (0 before the start). */
  rounds: number;
  currentRound: number;
  minRating: number | null;
  maxRating: number | null;
  maxPlayers: number | null;
  playerCount: number;
  organizer: string;
  community: { slug: string; name: string } | null;
  prize: string | null;
  prizeXp: number[];
  /** Viewer: registered and not withdrawn / paused. */
  registered: boolean;
  /** Viewer can cancel it (creator / community admin, before the start). */
  canManage: boolean;
  /** Viewer's rating in the subject + mode (null when logged out). */
  myRating: number | null;
  /** Why the viewer can't join now (null = can). */
  joinBlock: TournamentJoinBlock | null;
}

export interface TournamentStanding {
  rank: number;
  user: TournamentUser;
  points: number;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  /** Arena: wins in a row (2+ = fire). */
  streak: number;
  /** Swiss: Buchholz (sum of opponents' points). Others 0. */
  tiebreak: number;
  withdrawn: boolean;
  /** Knockout: round the player lost in (null = still in / champion). */
  eliminatedRound: number | null;
  /** In a live tournament game right now. */
  playing: boolean;
  /** Prize XP granted at the end. */
  prizeXp: number;
}

export type TournamentGameResult = "a" | "b" | "draw" | "bye" | "void" | "double_forfeit";

export interface TournamentGame {
  id: string;
  round: number;
  slot: number;
  a: TournamentUser;
  b: TournamentUser | null;
  status: "pending" | "playing" | "done";
  result: TournamentGameResult | null;
  forfeit: boolean;
  /** Duel points (null until played). */
  scoreA: number | null;
  scoreB: number | null;
  /** Tournament points each side got. */
  pointsA: number;
  pointsB: number;
  fireA: boolean;
  fireB: boolean;
  duelId: string | null;
  at: number;
}

/** Knockout match = the games of one bracket slot. Final = first to 2 wins; draws are replayed (max 3 / 5 games, then the better seed). */
export interface TournamentMatch {
  round: number;
  slot: number;
  a: TournamentUser | null;
  b: TournamentUser | null;
  winsA: number;
  winsB: number;
  /** Single-game match: the duel score; series: wins. */
  scoreA: number | null;
  scoreB: number | null;
  winnerId: string | null;
  status: "waiting" | "pending" | "playing" | "done";
}

export interface TournamentDetail extends TournamentInfo {
  standings: TournamentStanding[];
  /** Swiss + knockout: every game; arena: the latest 50. Oldest first. */
  games: TournamentGame[];
  /** Knockout bracket by round (empty before the start / other formats). */
  bracket: TournamentMatch[][];
}

export interface TournamentCreatePayload {
  name: string;
  description?: string;
  format: TournamentFormat;
  subjectId: string;
  mode: Exclude<DuelMode, "daily">;
  rated?: boolean;
  /** Epoch ms, at least 1 minute ahead. */
  startsAt: number;
  /** Arena length 10–180 (default 60). */
  durationMin?: number;
  /** Swiss rounds 3–9 (default 5). */
  rounds?: number;
  minRating?: number | null;
  maxRating?: number | null;
  maxPlayers?: number | null;
  /** Community tournament (admins only). */
  communitySlug?: string;
  prize?: string;
}

/** A tournament game was paired for me: open the duel page (it re-syncs the running duel). */
export interface TournamentPairedPayload {
  tournamentId: string;
  name: string;
  duelId: string;
  round: number;
  subjectId: string;
  mode: DuelMode;
  opponent: TournamentUser;
}

export interface TournamentWatchPayload {
  tournamentId: string;
}

// Declaration merging: tournament fields / events added to the interfaces above.
export interface MatchFoundPayload {
  /** Set when the duel is a tournament game. */
  tournament?: { id: string; name: string; round: number };
}

export interface ServerToClientEvents {
  /** Full tournament state (with the viewer's `registered` / `joinBlock`) to everyone watching it. */
  "tournament.updated": (p: TournamentDetail) => void;
  "tournament.paired": (p: TournamentPairedPayload) => void;
}

export interface ClientToServerEvents {
  /** Tournament page open: live updates; in a live arena it also means "ready to be paired". */
  "tournament.watch": (p: TournamentWatchPayload) => void;
  "tournament.unwatch": (p: TournamentWatchPayload) => void;
}

// ---------- Moderation queue, platform roles, bans (backend src/moderation/, REST /mod/* and /admin/*) ----------

/** `users.role`. moderator / admin see the moderation queue; only admin changes roles. */
export type PlatformRole = "student" | "teacher" | "moderator" | "admin";
export type ReportTargetType = "question" | "user" | "room" | "message" | "room_message" | "post" | "comment";
/** Why it is reported. harassment / sexual / selfharm / threat are child-safety categories → `severity: "high"` (top of the queue). */
export type ReportCategory = "spam" | "harassment" | "sexual" | "selfharm" | "threat" | "cheating" | "wrong_answer" | "other";
export type ReportSeverity = "high" | "normal";
export type ReportStatus = "open" | "resolved" | "rejected";

/** POST /reports. `targetId`: question id, user id / username, room code / id, message / room message / post / comment id. */
export interface ReportPayload {
  targetType: ReportTargetType;
  targetId: string;
  reason: string;
  category?: ReportCategory;
  /** User report sent from a chat: the server snapshots that user's recent messages to the reporter. */
  context?: "chat";
}

/** An active ban. `until` epoch ms; null = permanent. Also the body of 403 `{ error: "banned", until, reason }`. */
export interface ModBan {
  until: number | null;
  reason: string;
}

export interface ModUserRef {
  id: string;
  username: string;
  name: string;
  avatarColor: string;
  role: PlatformRole | "bot";
  ban: ModBan | null;
  /** Warnings ever given. */
  warnings: number;
}

/** One queue row = every report on the same target (`key` = `${targetType}:${targetId}`). */
export interface ModReportItem {
  key: string;
  targetType: ReportTargetType;
  targetId: string;
  /** open while any report on the target is open; otherwise how the last one was closed. */
  status: ReportStatus;
  /** high = a child-safety category or keywords in the reason; listed first. */
  severity: ReportSeverity;
  count: number;
  reasons: { reason: string; count: number }[];
  /** Up to 5, newest first. */
  reporters: ModUserRef[];
  firstAt: number;
  lastAt: number;
  /** Reported user / author of the reported content / room host (null: platform question, deleted user). */
  user: ModUserRef | null;
  question?: { id: string; stem: string; subjectId: string; topic: string; status: string; reportCount: number; options: { id: string; text: string }[]; correctAnswer: string[] };
  /** Message / post / comment text, room name — as it was when reported. */
  text?: string;
  /** User reports from a chat: the reported user's last messages to the reporter. */
  lines?: { text: string; at: number }[];
  /** App path to look at the target (profile, community, room). */
  href?: string;
  /** The content is already gone (question archived, post / comment / message removed, room closed). */
  removed: boolean;
  action: string | null;
  resolvedBy: ModUserRef | null;
  resolvedAt: number | null;
}

/** An anti-cheat flag (`duel_players.suspicious`) not reviewed yet. */
export interface ModFlaggedDuel {
  duelId: string;
  user: ModUserRef;
  opponent: ModUserRef;
  subjectId: string;
  mode: string;
  rated: boolean;
  outcome: "win" | "loss" | "draw" | null;
  at: number;
  reasons: IntegrityReason[];
  /** 0–99 heuristic from the reasons, tab switches and earlier flags. */
  risk: number;
  tabSwitches: number;
  answered: number;
  correct: number;
  /** Average time of correct answers, ms (null: none correct). */
  avgCorrectMs: number | null;
  /** Other flagged duels of this player (reviewed or not). */
  otherFlags: number;
}

/** A question waiting for approval (`questions.status = 'pending'`). */
export interface ModPendingQuestion {
  id: string;
  stem: string;
  subjectId: string;
  topic: string;
  source: string;
  author: ModUserRef | null;
  at: number;
  options: { id: string; text: string }[];
  correctAnswer: string[];
  explanation: string;
  difficultyLabel: DifficultyLabel;
  /** Content strategy (PRD §5.5): origin, licence, attribution. */
  origin: QuestionOrigin;
  license: string;
  sourceName: string | null;
  sourceUrl: string | null;
}

/** POST /mod/questions/:id. approve may fix the text first (`edit`). */
export interface ModQuestionDecision {
  action: "approve" | "reject";
  note?: string;
  edit?: Partial<Pick<QuestionSubmitPayload, "stem" | "options" | "correct" | "explanation" | "topic">>;
}

// ---------- Community questions (PRD §5.5) ----------
export type QuestionLicense = "CC BY 4.0" | "CC BY-SA 4.0" | "Public domain" | "Ilm-Mate";

/** POST /questions — a user sends a question; it waits for a moderator (`pending`). */
export interface QuestionSubmitPayload {
  subjectId: string;
  topic: string;
  stem: string;
  /** Exactly 4 options. */
  options: string[];
  /** Index of the correct option (0–3). */
  correct: number;
  explanation: string;
  difficulty: DifficultyLabel;
  /** "My own work" = CC BY 4.0 with the author's username. */
  license: QuestionLicense;
  sourceName?: string;
  sourceUrl?: string;
  /** Drafted with "AI bilan yaratish" (and edited by the user): stored with origin "ai" until a moderator approves it,
   *  which turns it into "community" (a human checked it). */
  aiAssisted?: boolean;
}

/** POST /questions/ai-draft — AI drafts to edit and send with POST /questions (nothing is stored). */
export interface QuestionDraftPayload {
  subjectId: string;
  topic?: string;
  difficulty?: DifficultyLabel;
  /** 1–10 */
  count: number;
  /** Optional text the questions must be based on (else the model writes from the subject + topic). */
  sourceText?: string;
}

export interface QuestionDraft {
  topic: string;
  stem: string;
  options: string[];
  correct: number;
  explanation: string;
}

export interface QuestionDraftResponse {
  drafts: QuestionDraft[];
}

/** GET /questions/mine */
export interface MyQuestion {
  id: string;
  subjectId: string;
  topic: string;
  stem: string;
  status: "pending" | "approved" | "rejected" | "archived" | "draft";
  origin: QuestionOrigin;
  license: string;
  createdAt: number;
  timesAnswered: number;
  timesCorrect: number;
}

export interface ModSummary {
  reports: number;
  flagged: number;
  pending: number;
  /** Public rooms waiting for approval. */
  rooms: number;
  /** Open high-severity (child-safety) report targets. */
  urgent: number;
}

/** GET /mod/rooms — a public room waiting for approval. */
export interface ModPendingRoom {
  code: string;
  name: string;
  type: RoomType;
  subjectId: string;
  topic: string | null;
  host: ModUserRef;
  createdAt: number;
}

export type ModReportAction = "dismiss" | "remove" | "warn" | "ban";
/** POST /mod/reports/action — closes every open report on the target. */
export interface ModReportActionPayload {
  targetType: ReportTargetType;
  targetId: string;
  action: ModReportAction;
  /** ban: days (1–3650); null / omitted = permanent. */
  days?: number | null;
  note?: string;
  /** warn / ban: also remove the reported content. */
  removeContent?: boolean;
}
/** POST /mod/duels/:duelId/:userId */
export interface ModDuelActionPayload {
  action: "dismiss" | "warn" | "ban";
  days?: number | null;
  note?: string;
}
/** POST /mod/users/:id/ban */
export interface ModBanPayload {
  days?: number | null;
  reason: string;
}

export interface ModSanction {
  id: string;
  kind: "warn" | "ban";
  reason: string;
  until: number | null;
  at: number;
  by: ModUserRef | null;
  liftedAt: number | null;
  active: boolean;
}

export interface ModUserDetail {
  user: ModUserRef;
  sanctions: ModSanction[];
  /** Reports about this user or their content. */
  reports: number;
  /** Anti-cheat flags. */
  flags: number;
}

export interface ModLogEntry {
  id: string;
  action: string;
  targetType: string;
  targetId: string;
  actor: ModUserRef | null;
  user: ModUserRef | null;
  details: Record<string, unknown>;
  at: number;
}

export interface AdminStats {
  users: number;
  duelsToday: number;
  openReports: number;
  flagged: number;
  pending: number;
  banned: number;
}

export interface AdminUserRow extends ModUserRef {
  region: string | null;
  xp: number;
  createdAt: number;
}

/** Profile badge earned on the server (`/me`, `/users/:username` → `badges`). `champion` = "Turnir g‘olibi". */
export interface UserBadge {
  code: string;
  /** Times earned (e.g. tournaments won). */
  count: number;
  lastAt: number;
}

// Declaration merging: class tournaments (teacher "Sinf turniri").
export interface TournamentInfo {
  /** Class tournament: only the class's students (and its teacher) can join (`joinBlock` "members_only"). */
  class?: { id: string; name: string } | null;
}
export interface TournamentCreatePayload {
  /** The teacher of this class creates a class tournament (its students get a `tournament` notification). */
  classId?: string;
}

// ---------- Live Quiz (Kahoot-style, host-led) — REST /api/live + Socket.IO `lq.*` ----------
// A logged-in host (usually a teacher) opens a session from the question bank and shows the 6-digit PIN on a big
// screen. Players (logged in) join with the PIN and a nickname. The host starts and advances; the server owns the
// question timer and scoring: correct = round(1000 · (1 − t / 2T)) + streak bonus (100 per correct in a row after
// the first, max 500). Flow: lobby → question → reveal (answer counts) → leaderboard → … → ended (podium).
// Every change pushes `lq.state` to each participant from their own perspective.

export type LiveQuizPhase = "lobby" | "question" | "reveal" | "leaderboard" | "ended";

export interface LiveQuizPlayer {
  id: string;
  nickname: string;
  avatarColor: string;
  score: number;
  /** 1-based, ties share a rank. */
  rank: number;
  /** Correct answers in a row. */
  streak: number;
  correct: number;
  /** Answered the current question (question phase). */
  answered: boolean;
}

export interface LiveQuizMe {
  id: string;
  nickname: string;
  score: number;
  rank: number;
  streak: number;
  correct: number;
  /** My answer to the current question (option id) or null. */
  answer: string | null;
  /** After the reveal: was it correct, points earned for it. */
  lastCorrect: boolean | null;
  lastPoints: number;
}

export interface LiveQuizState {
  pin: string;
  title: string;
  subjectId: string;
  phase: LiveQuizPhase;
  host: { id: string; username: string; name: string; avatarColor: string };
  isHost: boolean;
  playerCount: number;
  /** lobby: everyone (join order); leaderboard: top 5; ended: everyone for the host, top 5 for players. */
  players: LiveQuizPlayer[];
  /** 0-based index of the current question; -1 in the lobby. */
  index: number;
  total: number;
  timeSec: number;
  /** question / reveal: the current question (never with the answer during `question`). */
  question: PublicQuestion | null;
  /** question phase: server deadline (epoch ms). */
  endsAt: number | null;
  answeredCount: number;
  /** null for the host. */
  me: LiveQuizMe | null;
  /** reveal and later: correct option ids, how many picked each option, the explanation. */
  reveal: { correct: string[]; counts: Record<string, number>; explanation: string } | null;
  /** ended: top 3. */
  podium: LiveQuizPlayer[];
  /** Server clock, to correct the client's timer. */
  serverNow: number;
}

/** POST /api/live */
export interface LiveQuizCreatePayload {
  subjectId: string;
  /** 5–20 questions. */
  count: number;
  /** Seconds per question: 10, 20 or 30. */
  timeSec: number;
  topic?: string;
  title?: string;
}

/** POST /api/live/:pin/join */
export interface LiveQuizJoinPayload {
  nickname: string;
}

export type LiveQuizHostAction = "start" | "next" | "end" | "kick";

export interface ServerToClientEvents {
  "lq.state": (p: LiveQuizState) => void;
  /** The host removed me (or ended the session before I joined). */
  "lq.kicked": (p: { pin: string }) => void;
}

export interface ClientToServerEvents {
  /** Open the session screen: re-sends `lq.state` (refresh-safe). */
  "lq.watch": (p: { pin: string }) => void;
  "lq.answer": (p: { pin: string; index: number; optionId: string }) => void;
  "lq.host": (p: { pin: string; action: LiveQuizHostAction; playerId?: string }) => void;
}

// ---------- Teacher-run class duels — REST /api/classes/:id/matches + Socket.IO `classduel.*` ----------
// The class teacher pairs two students (or "pair everyone" by rating). Both get a `class_duel` notification and open
// `/duel/live?classMatch=<id>`, which sends `classduel.ready`. When both are ready the server starts a normal live duel
// (source "class"; `match.found` as usual). The teacher watches every pair's live score with GET …/matches.
// A pending pair expires after 10 minutes. Each student has at most one pending/live class duel.

export type ClassMatchStatus = "pending" | "live" | "finished" | "aborted" | "expired" | "cancelled";

export interface ClassMatchSide {
  user: ClassUser;
  /** On the waiting screen right now (pending only). */
  ready: boolean;
  /** Live / final score; null before the duel starts. */
  score: number | null;
  /** Question the student is on (0-based, live only). */
  index: number | null;
  done: boolean;
}

export interface ClassMatchInfo {
  id: string;
  classId: string;
  className: string;
  subjectId: string;
  mode: DuelMode;
  rated: boolean;
  status: ClassMatchStatus;
  a: ClassMatchSide;
  b: ClassMatchSide;
  /** Set once the duel started (→ `/duel/:id/result` when finished). */
  duelId: string | null;
  totalQuestions: number;
  winnerId: string | null;
  createdAt: number;
  expiresAt: number;
}

/** POST /classes/:id/matches (teacher): explicit `pairs` (user ids or usernames) or `auto` = all students by rating. */
export interface ClassMatchCreatePayload {
  pairs?: { a: string; b: string }[];
  auto?: boolean;
  /** Defaults to the class subject. */
  subjectId?: string;
  mode: DuelMode;
  rated?: boolean;
}

export type ClassMatchErrorReason = "not_found" | "not_yours" | "expired" | "cancelled" | "finished" | "busy";

export interface ServerToClientEvents {
  /** A class duel I'm in (or teach) changed: the other student got ready / it started / ended / was cancelled. */
  "classduel.update": (p: ClassMatchInfo) => void;
  "classduel.error": (p: { matchId: string; reason: ClassMatchErrorReason }) => void;
}

export interface ClientToServerEvents {
  /** I'm on the waiting screen of this class duel (refresh-safe; re-syncs a running duel). */
  "classduel.ready": (p: { matchId: string }) => void;
}
