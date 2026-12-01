// Tournaments: DTOs, create / join / withdraw / cancel, list + detail reads. The live part (start, pairing,
// results, finish) is in ./engine.ts; pure pairing / scoring rules in ./pairing.ts.
import { and, asc, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { db, schema } from "../db/index.js";
import { MODE_CONFIG, type DuelMode } from "../contract/domain.js";
import type {
  TournamentCreatePayload,
  TournamentDetail,
  TournamentGame,
  TournamentInfo,
  TournamentJoinBlock,
  TournamentMatch,
  TournamentStanding,
  TournamentStatus,
  TournamentUser,
} from "../contract/events.js";
import { getRating } from "../realtime/data.js";
import { buchholz, knockoutState, sortStandings, type GameLite, type PlayerLite } from "./pairing.js";

const T = schema.tournaments;
const P = schema.tournamentPlayers;
const G = schema.tournamentGames;
const CM = schema.communityMembers;
export type TRow = typeof T.$inferSelect;
export type PRow = typeof P.$inferSelect;
export type GRow = typeof G.$inferSelect;

/** Thrown by the service; the router turns it into `res.status(status).json({ error: code, ...extra })`. */
export class TournamentError extends Error {
  constructor(
    public status: number,
    public code: string,
    public extra: Record<string, unknown> = {},
  ) {
    super(code);
  }
}
const fail = (status: number, code: string, extra?: Record<string, unknown>): never => {
  throw new TournamentError(status, code, extra);
};

export const MAX_UPCOMING_PER_CREATOR = 10;
/** Minutes one game can take (every question to its deadline + countdown / reveals). */
export const gameMinutes = (mode: DuelMode) => {
  const c = MODE_CONFIG[mode];
  return (c.questions * (c.secondsPerQuestion + 1.1) + 6) / 60;
};

export function estimateMinutes(format: TournamentRow["format"], mode: DuelMode, rounds: number, maxPlayers: number | null) {
  const g = gameMinutes(mode) + 0.5;
  if (format === "swiss") return Math.ceil(rounds * g);
  const r = Math.ceil(Math.log2(Math.max(2, maxPlayers ?? 16)));
  return Math.ceil((r - 1) * g + 3 * g); // final = up to 3 games
}
type TournamentRow = TRow;

export const endsAtOf = (t: TRow) =>
  t.endedAt && t.format !== "arena" ? t.endedAt.getTime() : t.startsAt.getTime() + t.durationMin * 60_000;

/** Arena accepts players until its end; swiss / knockout only before the start. */
export const isOpenForJoin = (t: TRow, now = Date.now()) =>
  t.status === "upcoming" || (t.status === "live" && t.format === "arena" && now < endsAtOf(t));

export async function findTournament(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return undefined;
  return db.query.tournaments.findFirst({ where: eq(T.id, id) });
}
export async function mustTournament(id: string) {
  return (await findTournament(id)) ?? fail(404, "not_found");
}

async function isCommunityAdmin(communityId: string, userId: string) {
  const m = await db.query.communityMembers.findFirst({ where: and(eq(CM.communityId, communityId), eq(CM.userId, userId)) });
  return !!m && m.status === "member" && (m.role === "owner" || m.role === "admin");
}

/** Class tournaments: the class's students and its teacher may play (same idea as community members_only). */
export async function inClass(classId: string, userId: string, tx: Pick<typeof db, "query"> = db) {
  const cls = await tx.query.classes.findFirst({ where: eq(schema.classes.id, classId) });
  if (!cls) return false;
  if (cls.teacherId === userId) return true;
  return !!(await tx.query.classMembers.findFirst({ where: and(eq(schema.classMembers.classId, classId), eq(schema.classMembers.userId, userId)) }));
}

/** Student ids of a class (to notify them about a new class tournament). */
export async function classStudentIds(classId: string) {
  const rows = await db.select({ userId: schema.classMembers.userId }).from(schema.classMembers).where(eq(schema.classMembers.classId, classId));
  return rows.map((r) => r.userId);
}

/** Class ids (of these) the viewer belongs to, as teacher or student, + class names. */
async function classAccess(classIds: string[], viewerId?: string) {
  if (!classIds.length) return { names: new Map<string, string>(), mine: new Set<string>() };
  const cls = await db.select({ id: schema.classes.id, name: schema.classes.name, teacherId: schema.classes.teacherId }).from(schema.classes).where(inArray(schema.classes.id, classIds));
  const mine = new Set(cls.filter((c) => c.teacherId === viewerId).map((c) => c.id));
  if (viewerId) {
    const rows = await db
      .select({ classId: schema.classMembers.classId })
      .from(schema.classMembers)
      .where(and(eq(schema.classMembers.userId, viewerId), inArray(schema.classMembers.classId, classIds)));
    for (const r of rows) mine.add(r.classId);
  }
  return { names: new Map(cls.map((c) => [c.id, c.name])), mine };
}

// ---------------------------------------------------------------- DTOs

async function usersById(ids: string[]) {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map<string, { id: string; username: string; name: string; avatarColor: string }>();
  const rows = await db
    .select({ id: schema.users.id, username: schema.users.username, name: schema.users.name, avatarColor: schema.users.avatarColor })
    .from(schema.users)
    .where(inArray(schema.users.id, unique));
  return new Map(rows.map((r) => [r.id, r]));
}

/** TournamentInfo for each row from the viewer's side (registered, canManage, rating, join block). */
export async function toInfos(rows: TRow[], viewerId?: string): Promise<TournamentInfo[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const counts = await db
    .select({ id: P.tournamentId, n: sql<number>`count(*)::int` })
    .from(P)
    .where(inArray(P.tournamentId, ids))
    .groupBy(P.tournamentId);
  const countOf = new Map(counts.map((c) => [c.id, c.n]));
  const communityIds = [...new Set(rows.map((r) => r.communityId).filter((x): x is string => !!x))];
  const comms = communityIds.length
    ? await db.select({ id: schema.communities.id, slug: schema.communities.slug, name: schema.communities.name }).from(schema.communities).where(inArray(schema.communities.id, communityIds))
    : [];
  const commOf = new Map(comms.map((c) => [c.id, c]));
  const mine = viewerId ? await db.select().from(P).where(and(eq(P.userId, viewerId), inArray(P.tournamentId, ids))) : [];
  const mineOf = new Map(mine.map((m) => [m.tournamentId, m]));
  const memberships = viewerId && communityIds.length
    ? await db.select().from(CM).where(and(eq(CM.userId, viewerId), inArray(CM.communityId, communityIds)))
    : [];
  const memberOf = new Map(memberships.map((m) => [m.communityId, m]));
  const classes = await classAccess([...new Set(rows.map((r) => r.classId).filter((x): x is string => !!x))], viewerId);
  const ratings = viewerId
    ? await db.select().from(schema.ratings).where(eq(schema.ratings.userId, viewerId))
    : [];
  const ratingOf = (subjectId: string, mode: string) => {
    const r = ratings.find((x) => x.subjectId === subjectId && x.mode === mode);
    return r ? Math.round(r.rating) : viewerId ? 1200 : null;
  };
  const now = Date.now();
  return rows.map((t) => {
    const me = mineOf.get(t.id);
    const myRating = ratingOf(t.subjectId, t.mode);
    const membership = t.communityId ? memberOf.get(t.communityId) : undefined;
    const isAdmin = !!membership && membership.status === "member" && (membership.role === "owner" || membership.role === "admin");
    const n = countOf.get(t.id) ?? 0;
    let joinBlock: TournamentJoinBlock | null = null;
    if (!isOpenForJoin(t, now) || (me && me.withdrawn && t.format !== "arena")) joinBlock = "closed";
    else if (t.communityId && membership?.status !== "member") joinBlock = "members_only";
    else if (t.classId && !classes.mine.has(t.classId)) joinBlock = "members_only";
    else if (!me && t.minRating !== null && myRating !== null && myRating < t.minRating) joinBlock = "rating_low";
    else if (!me && t.maxRating !== null && myRating !== null && myRating > t.maxRating) joinBlock = "rating_high";
    else if (!me && t.maxPlayers !== null && n >= t.maxPlayers) joinBlock = "full";
    const community = t.communityId ? commOf.get(t.communityId) : undefined;
    return {
      id: t.id,
      name: t.name,
      description: t.description,
      format: t.format,
      subjectId: t.subjectId,
      mode: t.mode,
      rated: t.rated,
      status: t.status,
      startsAt: t.startsAt.getTime(),
      endsAt: endsAtOf(t),
      durationMin: t.durationMin,
      rounds: t.rounds,
      currentRound: t.currentRound,
      minRating: t.minRating,
      maxRating: t.maxRating,
      maxPlayers: t.maxPlayers,
      playerCount: n,
      organizer: t.organizer,
      community: community ? { slug: community.slug, name: community.name } : null,
      class: t.classId ? { id: t.classId, name: classes.names.get(t.classId) ?? t.organizer } : null,
      prize: t.prize,
      prizeXp: t.prizeXp,
      registered: !!me && !me.withdrawn,
      canManage: !!viewerId && t.status === "upcoming" && (t.createdBy === viewerId || isAdmin),
      myRating,
      joinBlock,
    };
  });
}

export const toLite = (p: PRow): PlayerLite => ({
  userId: p.userId,
  rating: p.rating,
  points: p.points,
  wins: p.wins,
  byes: p.byes,
  seed: p.seed,
  eliminatedRound: p.eliminatedRound,
  withdrawn: p.withdrawn,
  lastOpponentId: p.lastOpponentId,
});

/** Standings rows in order (live order or the stored final ranks). */
export function orderPlayers(t: TRow, players: PRow[], games: GRow[]) {
  const pts = new Map(players.map((p) => [p.userId, p.points]));
  const rows = players.map((p) => ({ ...toLite(p), row: p, tiebreak: t.format === "swiss" ? buchholz(p.userId, games, pts) : 0 }));
  if (t.status === "finished" && rows.every((r) => r.row.rank !== null)) return rows.sort((a, b) => a.row.rank! - b.row.rank!);
  return sortStandings(t.format, rows);
}

export async function tournamentDetail(id: string, viewerId?: string): Promise<TournamentDetail> {
  const t = await mustTournament(id);
  const [info] = await toInfos([t], viewerId);
  const players = await db.select().from(P).where(eq(P.tournamentId, t.id));
  const games = await db.select().from(G).where(eq(G.tournamentId, t.id)).orderBy(asc(G.createdAt));
  const users = await usersById(players.map((p) => p.userId));
  const ratingOf = new Map(players.map((p) => [p.userId, p.rating]));
  const tu = (id: string): TournamentUser => {
    const u = users.get(id);
    return { id, username: u?.username ?? "deleted", name: u?.name ?? "—", avatarColor: u?.avatarColor ?? "#888888", rating: ratingOf.get(id) ?? 1200 };
  };
  const playing = new Set(games.filter((g) => g.status === "playing").flatMap((g) => [g.aId, g.bId ?? ""]));
  const standings: TournamentStanding[] = orderPlayers(t, players, games).map((r, i) => ({
    rank: i + 1,
    user: tu(r.userId),
    points: r.row.points,
    games: r.row.games,
    wins: r.row.wins,
    draws: r.row.draws,
    losses: r.row.losses,
    streak: r.row.streak,
    tiebreak: r.tiebreak,
    withdrawn: r.row.withdrawn,
    eliminatedRound: r.row.eliminatedRound,
    playing: playing.has(r.userId),
    prizeXp: r.row.prizeXp,
  }));
  const shown = t.format === "arena" ? games.slice(-50) : games;
  const gameDtos: TournamentGame[] = shown.map((g) => ({
    id: g.id,
    round: g.round,
    slot: g.slot,
    a: tu(g.aId),
    b: g.bId ? tu(g.bId) : null,
    status: g.status,
    result: g.result,
    forfeit: g.forfeit,
    scoreA: g.scoreA,
    scoreB: g.scoreB,
    pointsA: g.pointsA,
    pointsB: g.pointsB,
    fireA: g.fireA,
    fireB: g.fireB,
    duelId: g.duelId,
    at: (g.endedAt ?? g.startedAt ?? g.createdAt).getTime(),
  }));
  let bracket: TournamentMatch[][] = [];
  if (t.format === "knockout" && t.rounds > 0) {
    const state = knockoutState(t.rounds, players.map(toLite), games as GameLite[]);
    bracket = state.map((row) =>
      row.map((m) => {
        const single = m.round !== t.rounds;
        const last = [...m.games].reverse().find((g) => g.status === "done" && (g.result === "a" || g.result === "b" || g.result === "draw") && !g.forfeit);
        const lastA = last ? (last.aId === m.a ? last.scoreA : last.scoreB) : null;
        const lastB = last ? (last.aId === m.a ? last.scoreB : last.scoreA) : null;
        return {
          round: m.round,
          slot: m.slot,
          a: m.a ? tu(m.a) : null,
          b: m.b ? tu(m.b) : null,
          winsA: m.winsA,
          winsB: m.winsB,
          scoreA: single ? lastA : m.games.length ? m.winsA : null,
          scoreB: single ? lastB : m.games.length ? m.winsB : null,
          winnerId: m.winner,
          status: m.status,
        };
      }),
    );
  }
  return { ...info, standings, games: gameDtos, bracket };
}

export async function listTournaments(viewerId: string | undefined, opts: { status: TournamentStatus | "all"; community?: string; mine?: boolean; classId?: string; limit: number }) {
  const conds = [];
  // Class tournaments are listed only to the class (its teacher + students).
  conds.push(
    viewerId
      ? sql`(${T.classId} is null or exists (select 1 from ${schema.classes} c where c.id = ${T.classId} and c.teacher_id = ${viewerId})
             or exists (select 1 from ${schema.classMembers} m where m.class_id = ${T.classId} and m.user_id = ${viewerId}))`
      : sql`${T.classId} is null`,
  );
  if (opts.classId) conds.push(eq(T.classId, opts.classId));
  if (opts.status !== "all") conds.push(eq(T.status, opts.status));
  else conds.push(inArray(T.status, ["upcoming", "live", "finished"]));
  if (opts.community) {
    const c = await db.query.communities.findFirst({ where: eq(schema.communities.slug, opts.community.toLowerCase()) });
    if (!c) return [];
    conds.push(eq(T.communityId, c.id));
  }
  if (opts.mine) {
    if (!viewerId) return [];
    conds.push(sql`exists (select 1 from ${P} where ${P.tournamentId} = ${T.id} and ${P.userId} = ${viewerId})`);
  }
  const order = opts.status === "finished" ? [desc(T.startsAt)] : [asc(T.startsAt)];
  const rows = await db.select().from(T).where(and(...conds)).orderBy(...order).limit(opts.limit);
  return toInfos(rows, viewerId);
}

// ---------------------------------------------------------------- writes

export async function createTournament(user: { id: string }, input: TournamentCreatePayload) {
  const now = Date.now();
  if (input.startsAt < now + 60_000) fail(400, "starts_too_soon");
  if (input.startsAt > now + 60 * 86_400_000) fail(400, "starts_too_late");
  if (input.minRating != null && input.maxRating != null && input.minRating >= input.maxRating) fail(400, "bad_rating_range");
  let communityId: string | null = null;
  let classId: string | null = null;
  let organizer: string;
  if (input.communitySlug && input.classId) fail(400, "bad_scope");
  if (input.classId) {
    const cls = /^[0-9a-f-]{36}$/i.test(input.classId) ? await db.query.classes.findFirst({ where: eq(schema.classes.id, input.classId) }) : undefined;
    if (!cls) fail(404, "class_not_found");
    if (cls!.teacherId !== user.id) fail(403, "not_class_teacher");
    classId = cls!.id;
    organizer = cls!.name;
  } else if (input.communitySlug) {
    const c = await db.query.communities.findFirst({ where: eq(schema.communities.slug, input.communitySlug.toLowerCase()) });
    if (!c) fail(404, "community_not_found");
    if (!(await isCommunityAdmin(c!.id, user.id))) fail(403, "not_admin");
    communityId = c!.id;
    organizer = c!.name;
  } else {
    const u = await db.query.users.findFirst({ where: eq(schema.users.id, user.id), columns: { name: true } });
    organizer = u?.name ?? "Ilm-Mate";
  }
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(T)
    .where(and(eq(T.createdBy, user.id), eq(T.status, "upcoming"), gte(T.startsAt, new Date())));
  if (n >= MAX_UPCOMING_PER_CREATOR) fail(429, "too_many_tournaments");
  const rounds = input.format === "swiss" ? (input.rounds ?? 5) : 0;
  const durationMin =
    input.format === "arena" ? (input.durationMin ?? 60) : estimateMinutes(input.format, input.mode, rounds, input.maxPlayers ?? null);
  const [row] = await db
    .insert(T)
    .values({
      name: input.name.trim(),
      description: input.description?.trim() ?? "",
      format: input.format,
      subjectId: input.subjectId,
      mode: input.mode,
      rated: input.rated ?? true,
      startsAt: new Date(input.startsAt),
      durationMin,
      rounds,
      minRating: input.minRating ?? null,
      maxRating: input.maxRating ?? null,
      maxPlayers: input.format === "knockout" ? Math.min(input.maxPlayers ?? 16, 64) : (input.maxPlayers ?? null),
      communityId,
      classId,
      createdBy: user.id,
      organizer,
      prize: input.prize?.trim() || null,
    })
    .returning();
  return row;
}

/** Register (or come back after a pause in an arena). Rating limits are checked against the subject + mode rating. */
export async function joinTournament(id: string, userId: string) {
  const t = await mustTournament(id);
  return db.transaction(async (tx) => {
    // Lock the tournament row so the max-players check can't race.
    const [locked] = await tx.select().from(T).where(eq(T.id, t.id)).for("update");
    const existing = await tx.query.tournamentPlayers.findFirst({ where: and(eq(P.tournamentId, t.id), eq(P.userId, userId)) });
    if (!isOpenForJoin(locked)) fail(409, "closed");
    if (existing) {
      if (!existing.withdrawn) return locked;
      if (locked.format !== "arena" && locked.status !== "upcoming") fail(409, "closed");
      await tx.update(P).set({ withdrawn: false }).where(and(eq(P.tournamentId, t.id), eq(P.userId, userId)));
      return locked;
    }
    if (locked.communityId) {
      const m = await tx.query.communityMembers.findFirst({ where: and(eq(CM.communityId, locked.communityId), eq(CM.userId, userId)) });
      if (m?.status !== "member") fail(403, "members_only");
    }
    if (locked.classId && !(await inClass(locked.classId, userId, tx))) fail(403, "members_only");
    const rating = Math.round((await getRating(userId, locked.subjectId, locked.mode)).rating);
    if (locked.minRating !== null && rating < locked.minRating) fail(403, "rating_low", { minRating: locked.minRating, myRating: rating });
    if (locked.maxRating !== null && rating > locked.maxRating) fail(403, "rating_high", { maxRating: locked.maxRating, myRating: rating });
    if (locked.maxPlayers !== null) {
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(P).where(eq(P.tournamentId, t.id));
      if (n >= locked.maxPlayers) fail(409, "full", { maxPlayers: locked.maxPlayers });
    }
    await tx.insert(P).values({ tournamentId: t.id, userId, rating });
    return locked;
  });
}

/**
 * Upcoming: leave the list. Live arena: pause (not paired; join again to continue). Live swiss / knockout:
 * withdraw for good (no more pairings; an unplayed knockout game is forfeited).
 */
export async function withdrawTournament(id: string, userId: string) {
  const t = await mustTournament(id);
  const me = await db.query.tournamentPlayers.findFirst({ where: and(eq(P.tournamentId, t.id), eq(P.userId, userId)) });
  if (!me) fail(404, "not_registered");
  if (t.status === "upcoming") {
    await db.delete(P).where(and(eq(P.tournamentId, t.id), eq(P.userId, userId)));
  } else if (t.status === "live") {
    await db.update(P).set({ withdrawn: true }).where(and(eq(P.tournamentId, t.id), eq(P.userId, userId)));
  } else fail(409, "closed");
  return t;
}

/** Creator / community admin cancels before the start. Returns the registered player ids (to notify). */
export async function cancelTournament(id: string, userId: string) {
  const t = await mustTournament(id);
  const allowed = t.createdBy === userId || (t.communityId ? await isCommunityAdmin(t.communityId, userId) : false);
  if (!allowed) fail(403, "forbidden");
  if (t.status !== "upcoming") fail(409, "not_upcoming");
  const [row] = await db.update(T).set({ status: "cancelled", endedAt: new Date() }).where(and(eq(T.id, t.id), eq(T.status, "upcoming"))).returning();
  if (!row) fail(409, "not_upcoming");
  const players = await db.select({ userId: P.userId }).from(P).where(eq(P.tournamentId, t.id));
  return { t: row, playerIds: players.map((p) => p.userId) };
}
