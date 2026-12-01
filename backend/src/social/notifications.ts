// In-app notifications (PRD §5.5): stored in `notifications`, pushed live as `notification.new`.
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, schema } from "../db/index.js";
import type { DuelMode, PlayerSummary } from "../contract/domain.js";
import type { AppNotification, ChatChallenge, DuelOutcome, NotificationKind } from "../contract/events.js";
import { SUBJECTS } from "../db/questions-data.js";
import { emitToUser } from "../realtime/hub.js";

type Row = typeof schema.notifications.$inferSelect;
type Actor = NonNullable<AppNotification["actor"]>;

const MODE_NAMES: Record<string, string> = { bullet: "Bullet", blitz: "Blitz", rapid: "Rapid", daily: "Kunlik" };
export const subjectName = (id: string) => SUBJECTS.find((s) => s.id === id)?.name ?? id;
export const duelLabel = (subjectId: string, mode: string) => `${subjectName(subjectId)} · ${MODE_NAMES[mode] ?? mode}`;

function toDto(row: Row, actor?: Actor): AppNotification {
  return { id: row.id, kind: row.kind, text: row.text, href: row.href, at: row.createdAt.getTime(), read: row.readAt !== null, ...(actor ? { actor } : {}) };
}

async function actorsById(ids: string[]) {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map<string, Actor>();
  const rows = await db
    .select({ id: schema.users.id, username: schema.users.username, name: schema.users.name, avatarColor: schema.users.avatarColor })
    .from(schema.users)
    .where(inArray(schema.users.id, unique));
  return new Map(rows.map((r) => [r.id, r]));
}

/** Stores a notification and pushes it to the user's open tabs. Bots never get notifications. */
export async function notify(input: { userId: string; kind: NotificationKind; text: string; href: string; actorId?: string; read?: boolean }) {
  const target = await db.query.users.findFirst({ where: eq(schema.users.id, input.userId), columns: { role: true } });
  if (!target || target.role === "bot") return null;
  const [row] = await db
    .insert(schema.notifications)
    .values({ userId: input.userId, kind: input.kind, text: input.text, href: input.href, actorId: input.actorId, readAt: input.read ? new Date() : null })
    .returning();
  const actor = input.actorId ? (await actorsById([input.actorId])).get(input.actorId) : undefined;
  const dto = toDto(row, actor);
  emitToUser(input.userId, "notification.new", dto);
  return dto;
}

export async function listNotifications(userId: string, opts: { limit: number; before?: string }) {
  const conds = [eq(schema.notifications.userId, userId)];
  if (opts.before) {
    conds.push(sql`(${schema.notifications.createdAt}, ${schema.notifications.id}) < (select n2.created_at, n2.id from ${schema.notifications} n2 where n2.id = ${opts.before} and n2.user_id = ${userId})`);
  }
  const rows = await db
    .select()
    .from(schema.notifications)
    .where(and(...conds))
    .orderBy(desc(schema.notifications.createdAt), desc(schema.notifications.id))
    .limit(opts.limit + 1);
  const page = rows.slice(0, opts.limit);
  const actors = await actorsById(page.map((r) => r.actorId).filter((x): x is string => !!x));
  return { items: page.map((r) => toDto(r, r.actorId ? actors.get(r.actorId) : undefined)), hasMore: rows.length > opts.limit, unread: await unreadNotifications(userId) };
}

export async function unreadNotifications(userId: string) {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.notifications)
    .where(and(eq(schema.notifications.userId, userId), isNull(schema.notifications.readAt)));
  return r.n;
}

/** Marks the given notifications (or all when `ids` is empty/undefined) as read. */
export async function markNotificationsRead(userId: string, ids?: string[]) {
  const conds = [eq(schema.notifications.userId, userId), isNull(schema.notifications.readAt)];
  if (ids?.length) conds.push(inArray(schema.notifications.id, ids));
  await db.update(schema.notifications).set({ readAt: new Date() }).where(and(...conds));
  return unreadNotifications(userId);
}

// ---------- Typed helpers (one per event that creates a notification) ----------
type UserRef = { id: string; username: string };

export const notifyFriendRequest = (to: string, from: UserRef) =>
  notify({ userId: to, kind: "friend_request", text: `${from.username} do‘stlik so‘rovi yubordi`, href: "/friends?tab=requests", actorId: from.id });

export const notifyFriendAccepted = (to: string, by: UserRef) =>
  notify({ userId: to, kind: "friend_accepted", text: `${by.username} do‘stlik so‘rovingizni qabul qildi`, href: `/profile/${by.username}`, actorId: by.id });

export const notifyChallengeLink = (to: string, from: UserRef, c: ChatChallenge) =>
  notify({ userId: to, kind: "duel_invite", text: `${from.username} sizni ${duelLabel(c.subjectId, c.mode)} duelga chaqirdi`, href: `/d/${c.code}`, actorId: from.id });

export const notifyRematchMissed = (to: string, from: PlayerSummary, subjectId: string, mode: DuelMode) =>
  notify({ userId: to, kind: "rematch_missed", text: `${from.username} revansh taklif qildi (${duelLabel(subjectId, mode)}) — javob berilmadi`, href: `/profile/${from.username}`, actorId: from.id });

/**
 * Daily duel: it's my turn. `why`: created — someone started a daily duel against me (or joined my seek);
 * finished — the opponent played their whole set; remind — the opponent nudged me.
 */
export function notifyDailyTurn(to: string, from: UserRef, subjectId: string, why: "created" | "joined" | "finished" | "remind") {
  const what = `${subjectName(subjectId)} · kunlik duel`;
  const text = {
    created: `${from.username} sizni kunlik duelga chaqirdi (${what}) — navbat sizda`,
    joined: `${from.username} kunlik duelingizga qo‘shildi (${what}) — navbat sizda`,
    finished: `${from.username} savollarini yechib bo‘ldi (${what}) — navbat sizda`,
    remind: `${from.username} eslatmoqda: kunlik duelda navbat sizda (${what})`,
  }[why];
  return notify({ userId: to, kind: "daily_turn", text, href: "/daily-duels", actorId: from.id });
}

const RESULT_TEXT: Record<"promoted" | "demoted" | "stayed", (p: { rank: number; xp: number; tierName: string; newTierName: string }) => string> = {
  promoted: (p) => `Tabriklaymiz! ${p.newTierName} ligasiga ko‘tarildingiz (${p.tierName}da ${p.rank}-o‘rin, ${p.xp} XP)`,
  demoted: (p) => `${p.newTierName} ligasiga tushdingiz (${p.tierName}da ${p.rank}-o‘rin, ${p.xp} XP)`,
  stayed: (p) => `${p.tierName} ligasida qoldingiz (${p.rank}-o‘rin, ${p.xp} XP)`,
};

/** Week-end league result (PRD §8.3). */
export const notifyLeagueResult = (p: { userId: string; rank: number; xp: number; result: "promoted" | "demoted" | "stayed"; tierName: string; newTierName: string }) =>
  notify({ userId: p.userId, kind: "league", text: RESULT_TEXT[p.result](p), href: "/league" });

// ---------- Communities (PRD §5.6) ----------
type CommunityRef = { slug: string; name: string };
const communityHref = (c: CommunityRef, tab?: string) => `/c/${c.slug}${tab ? `?tab=${tab}` : ""}`;

/** To each admin of a closed community: someone asked to join. */
export const notifyCommunityJoinRequest = (to: string, from: UserRef, c: CommunityRef) =>
  notify({ userId: to, kind: "community", text: `${from.username} «${c.name}» guruhiga qo‘shilish so‘rovini yubordi`, href: communityHref(c, "members"), actorId: from.id });

export const notifyCommunityAccepted = (to: string, by: UserRef, c: CommunityRef) =>
  notify({ userId: to, kind: "community", text: `«${c.name}» guruhiga qabul qilindingiz`, href: communityHref(c), actorId: by.id });

export const notifyCommunityMention = (to: string, from: UserRef, c: CommunityRef, where: "post" | "comment") =>
  notify({
    userId: to,
    kind: "community",
    text: `${from.username} «${c.name}» guruhida ${where === "post" ? "postda" : "izohda"} sizni eslatdi`,
    href: communityHref(c),
    actorId: from.id,
  });

export const notifyCommunityComment = (to: string, from: UserRef, c: CommunityRef) =>
  notify({ userId: to, kind: "community", text: `${from.username} «${c.name}» guruhidagi postingizga izoh yozdi`, href: communityHref(c), actorId: from.id });

export const notifyCommunityRole = (to: string, by: UserRef, c: CommunityRef, role: "admin" | "member") =>
  notify({
    userId: to,
    kind: "community",
    text: role === "admin" ? `Siz «${c.name}» guruhida admin bo‘ldingiz` : `«${c.name}» guruhida adminlik olib tashlandi`,
    href: communityHref(c),
    actorId: by.id,
  });

/** Group-vs-group: to the rival community's admins (sent) or to the challenger's admins (accepted / declined). */
export function notifyCommunityBattle(to: string, by: UserRef, from: CommunityRef, rival: CommunityRef, what: "sent" | "accepted" | "declined") {
  const text = {
    sent: `«${from.name}» guruhi «${rival.name}» guruhini 5×5 bellashuvga chaqirdi`,
    accepted: `«${rival.name}» guruhi 5×5 chaqiruvingizni qabul qildi`,
    declined: `«${rival.name}» guruhi 5×5 chaqiruvingizni rad etdi`,
  }[what];
  return notify({ userId: to, kind: "community", text, href: communityHref(what === "sent" ? rival : from, "tournaments"), actorId: by.id });
}

const OUTCOME: Record<DuelOutcome, string> = { win: "G‘alaba", loss: "Mag‘lubiyat", draw: "Durang" };

/**
 * Duel result. If the player was connected when the duel ended (they saw the result screen) it is stored as
 * already read, so it shows in the list without lighting the unread badge.
 */
export function notifyDuelResult(p: {
  userId: string;
  opponent: PlayerSummary;
  duelId: string;
  subjectId: string;
  mode: DuelMode;
  outcome: DuelOutcome;
  delta: number | null;
  seenLive: boolean;
}) {
  const delta = p.delta === null ? "" : ` (${p.delta >= 0 ? "+" : ""}${p.delta})`;
  return notify({
    userId: p.userId,
    kind: "duel_result",
    text: `${OUTCOME[p.outcome]}: ${p.opponent.username} bilan ${duelLabel(p.subjectId, p.mode)}${delta}`,
    href: `/duel/${p.duelId}/result`,
    actorId: p.opponent.id,
    read: p.seenLive,
  });
}

// ---------- Teacher classes & assignments (PRD §8.8) ----------
type AssignmentRef = { id: string; title: string; dueAt: Date };
const DUE_FMT = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Tashkent", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
/** "05.12 18:00" on the Tashkent clock. */
export const dueLabel = (d: Date) => DUE_FMT.format(d).replace(",", "").replace("/", ".");

/** To each student: the teacher gave a new assignment. */
export const notifyAssignmentNew = (to: string, teacher: UserRef & { name: string }, a: AssignmentRef) =>
  notify({
    userId: to,
    kind: "assignment",
    text: `${teacher.name.split(" ")[0]} ustoz topshiriq berdi: «${a.title}», muddat — ${dueLabel(a.dueAt)}`,
    href: `/assignments/${a.id}`,
    actorId: teacher.id,
  });

/** To a student without a finished attempt, once, ASSIGNMENT_DUE_SOON_HOURS before the due date. */
export const notifyAssignmentDueSoon = (to: string, a: AssignmentRef) =>
  notify({ userId: to, kind: "assignment", text: `«${a.title}» topshirig‘i muddati yaqin — ${dueLabel(a.dueAt)}`, href: `/assignments/${a.id}` });

/** To the student when an attempt is scored. `seen` = they were on the result screen (stored as read). */
export const notifyAssignmentGraded = (to: string, a: { id: string; title: string }, r: { correct: number; total: number; percent: number }, seen: boolean) =>
  notify({ userId: to, kind: "assignment", text: `«${a.title}» baholandi: ${r.correct}/${r.total} (${r.percent}%)`, href: `/assignments/${a.id}`, read: seen });

/** To the teacher after the due date: how many students finished. */
export const notifyAssignmentClosed = (to: string, a: { id: string; title: string; classId: string }, done: number, total: number) =>
  notify({ userId: to, kind: "assignment", text: `«${a.title}» muddati tugadi: ${done}/${total} o‘quvchi topshirdi`, href: `/teacher?c=${a.classId}&tab=assignments` });
// ---------- Tournaments (src/tournaments/) ----------
type TournamentRef = { id: string; name: string };
export type TournamentNotice =
  | { kind: "soon"; minutes: number }
  | { kind: "started" }
  | { kind: "paired"; round: number; opponent: UserRef | null }
  | { kind: "result"; rank: number; players: number; xp: number }
  | { kind: "cancelled"; why: "few_players" | "organizer" };

/**
 * Tournament events (→ `/t/:id`): soon — starts in N minutes; started — an arena is live (open the page to be
 * paired); paired — a swiss / knockout round has my game (or a bye); result — final place (+ prize XP); cancelled.
 */
export function notifyTournament(to: string, t: TournamentRef, e: TournamentNotice) {
  const text =
    e.kind === "soon"
      ? `«${t.name}» ${e.minutes} daqiqadan keyin boshlanadi`
      : e.kind === "started"
        ? `«${t.name}» boshlandi — sahifani oching, juftlash avtomatik`
        : e.kind === "paired"
          ? e.opponent
            ? `«${t.name}»: ${e.round}-tur — raqibingiz ${e.opponent.username}`
            : `«${t.name}»: ${e.round}-turda raqib yo‘q — 1 ochko (bay)`
          : e.kind === "result"
            ? `«${t.name}» tugadi: ${e.rank}-o‘rin (${e.players} ishtirokchi)${e.xp > 0 ? ` · +${e.xp} XP` : ""}`
            : `«${t.name}» bekor qilindi${e.why === "few_players" ? " (ishtirokchilar yetarli emas)" : ""}`;
  return notify({ userId: to, kind: "tournament", text, href: `/t/${t.id}`, actorId: e.kind === "paired" ? e.opponent?.id : undefined });
}
