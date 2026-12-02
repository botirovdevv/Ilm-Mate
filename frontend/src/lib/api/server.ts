"use client";

/**
 * Real-backend implementations of the profile / home / leaderboard hooks (NEXT_PUBLIC_USE_MOCK=0).
 * `lib/api/index.ts` picks these or the mock ones once at module load, so hook order never changes.
 * Backend responses are mapped to the existing frontend types (MockUser, DuelRecord) so screens stay as they are.
 */
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/backend";
import { useSession } from "@/lib/stores/session-store";
import { SUBJECT_IDS, type MockUser } from "@/mocks/db/users";
import type { DuelRecord } from "@/lib/realtime/duel-records";
import type { PlayerSummary } from "@/lib/types/domain";
import type { UserBadge } from "@/lib/types/events";

/** Which mode's rating the profile cards, header and leaderboard show (default duel mode on home). */
export const DISPLAY_MODE = "blitz";

// ---------- Backend response shapes (backend/src/routes/api.ts) ----------
interface ServerRating {
  subjectId: string;
  mode: string;
  rating: number;
  rd: number;
  provisional: boolean;
  games: number;
  wins: number;
  losses: number;
  draws: number;
  peak: number;
  history: number[];
}
export interface ServerProfile {
  /** Own profile (/me) only: linked login methods (phone / email masked). */
  linked?: { telegram: boolean; google: boolean; phone: string | null; email: string | null };
  id: string;
  username: string;
  name: string;
  avatarColor: string;
  region: string | null;
  school: string | null;
  role: "student" | "teacher" | "moderator" | "admin" | "bot";
  xp: number;
  /** XP earned in the current league week (Tashkent Monday 00:00 →). */
  weeklyXp?: number;
  /** League tier name, e.g. "Oltin". */
  leagueName?: string;
  streak: number;
  createdAt: string;
  /** Only for myself and friends (privacy: never shown to strangers). */
  lastSeen?: string;
  ratings: ServerRating[];
  /** Own /me only. */
  birthYear?: number | null;
  minor?: boolean;
  privacy?: ServerPrivacy;
  /** Someone else's profile that is hidden from me (privacy "friends" / "private"). */
  private?: boolean;
  ratingsHidden?: boolean;
  /** Badges earned on the server (`champion` = "Turnir g‘olibi"). */
  badges?: UserBadge[];
}
export interface ServerPrivacy {
  profile: "public" | "friends" | "private";
  challenge: "everyone" | "friends" | "nobody";
  friendReq: "everyone" | "fof" | "nobody";
  showRating: boolean;
  league: boolean;
  dmStrangers: boolean;
}
interface ServerLeaderRow {
  rank: number;
  id: string;
  username: string;
  name: string;
  avatarColor: string;
  region: string | null;
  rating: number;
  games: number;
  /** Rating change since the start of this league week. */
  growth?: number;
}

export type LeaderboardScope = "all" | "region" | "friends" | "weekly";
export interface LeaderboardRow {
  user: MockUser;
  rating: number;
  games: number;
  growth: number;
  provisional: boolean;
  rank: number;
}

// ---------- Mapping ----------
type SubjectRating = MockUser["ratings"][string];
const emptyRating = (rating = 1200, rd = 350): SubjectRating => ({ rating, rd, games: 0, wins: 0, losses: 0, draws: 0, peak: rating, history: [rating] });

function mapRatings(list: ServerRating[]): MockUser["ratings"] {
  const out: MockUser["ratings"] = {};
  for (const s of SUBJECT_IDS) {
    const r = list.find((x) => x.subjectId === s && x.mode === DISPLAY_MODE);
    if (!r) {
      out[s] = emptyRating();
      continue;
    }
    const history = r.history.length ? [...r.history] : [r.rating];
    if (history[history.length - 1] !== r.rating) history.push(r.rating);
    out[s] = { rating: r.rating, rd: r.rd, games: r.games, wins: r.wins, losses: r.losses, draws: r.draws, peak: Math.max(r.peak, r.rating), history };
  }
  return out;
}

function relTime(at: number) {
  const m = Math.round((Date.now() - at) / 60_000);
  if (m < 5) return "hozir";
  if (m < 60) return `${m} daq. oldin`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} soat oldin`;
  return `${Math.round(h / 24)} kun oldin`;
}

/** Placeholder league name before the server says (new players start in Bronza). */
const DEFAULT_LEAGUE = "Bronza";

export function profileToUser(p: ServerProfile, isMe: boolean): MockUser {
  const seen = p.lastSeen ? new Date(p.lastSeen).getTime() : NaN;
  const online = isMe || (Number.isFinite(seen) && Date.now() - seen < 5 * 60_000);
  return {
    id: p.id,
    username: p.username,
    name: p.name,
    avatarColor: p.avatarColor,
    region: p.region ?? "",
    school: p.school ?? "",
    joined: p.createdAt.slice(0, 10),
    ratings: mapRatings(p.ratings),
    xp: p.xp,
    weeklyXp: p.weeklyXp ?? 0,
    streak: p.streak,
    league: p.leagueName ?? DEFAULT_LEAGUE,
    online: online ? "online" : "offline",
    lastSeen: online ? "hozir" : Number.isFinite(seen) ? relTime(seen) : "yashirin",
    role: p.role === "bot" ? "student" : p.role,
    isMe: isMe || undefined,
    badges: p.badges ?? [],
    privateProfile: p.private || undefined,
    ratingsHidden: p.ratingsHidden || undefined,
  };
}

/** Placeholder "me" built from the session store while GET /me is in flight (same on server and first client render). */
function sessionToUser(s: PlayerSummary, xp: number, streak: number): MockUser {
  const ratings: MockUser["ratings"] = {};
  for (const id of SUBJECT_IDS) ratings[id] = emptyRating();
  ratings.math = emptyRating(s.rating, s.rd);
  return {
    id: s.id, username: s.username, name: s.name, avatarColor: s.avatarColor, region: s.region ?? "", school: "",
    joined: "", ratings, xp, weeklyXp: 0, streak, league: DEFAULT_LEAGUE, online: "online", lastSeen: "hozir", role: "student", isMe: true,
  };
}

// ---------- Queries ----------
/** GET /me, and copy the server rating/profile into the session store (header, duel screen). */
async function fetchMe(): Promise<ServerProfile> {
  const p = await apiGet<ServerProfile>("/me");
  const r = p.ratings.find((x) => x.subjectId === "math" && x.mode === DISPLAY_MODE);
  useSession.setState((s) => ({
    user: {
      ...s.user,
      id: p.id,
      username: p.username,
      name: p.name,
      avatarColor: p.avatarColor,
      region: p.region ?? s.user.region,
      ...(r ? { rating: r.rating, rd: r.rd } : {}),
    },
    xp: p.xp,
    streak: p.streak,
  }));
  return p;
}
export const meQuery = { queryKey: ["me"], queryFn: fetchMe, staleTime: 0 } as const;

export function useMeServer(): MockUser {
  const { data } = useQuery(meQuery);
  const session = useSession((s) => s.user);
  const xp = useSession((s) => s.xp);
  const streak = useSession((s) => s.streak);
  return useMemo(() => (data ? profileToUser(data, true) : sessionToUser(session, xp, streak)), [data, session, xp, streak]);
}

export function useUserServer(username: string): MockUser | undefined {
  const me = useMeServer();
  const name = username.toLowerCase();
  const isMe = username === "me" || name === me.username.toLowerCase();
  const { data } = useQuery({
    queryKey: ["user", name],
    queryFn: () => apiGet<ServerProfile>(`/users/${encodeURIComponent(name)}`),
    enabled: !isMe,
    retry: false,
  });
  return useMemo(() => (isMe ? me : data ? profileToUser(data, data.id === me.id) : undefined), [isMe, me, data]);
}

export function useDuelHistoryServer(limit?: number): DuelRecord[] {
  const username = useSession((s) => s.user.username);
  const n = Math.min(50, limit ?? 50);
  const { data } = useQuery({
    queryKey: ["duels", username, n],
    queryFn: () => apiGet<DuelRecord[]>(`/users/${encodeURIComponent(username)}/duels?limit=${n}`),
    staleTime: 0,
  });
  return data ?? [];
}

export function useLeaderboardServer(subjectId: string, scope: LeaderboardScope, region?: string): LeaderboardRow[] {
  const me = useMeServer();
  const serverScope = scope; // "weekly" = rating growth since this league week's start (server-side)
  const reg = scope === "region" ? region || me.region : "";
  const qs = new URLSearchParams({ subject: subjectId, mode: DISPLAY_MODE, scope: serverScope, limit: "50" });
  if (reg) qs.set("region", reg);
  const { data } = useQuery({
    queryKey: ["leaderboard", subjectId, serverScope, reg],
    queryFn: () => apiGet<ServerLeaderRow[]>(`/leaderboard?${qs}`),
    staleTime: 0,
  });
  return useMemo(
    () =>
      (data ?? []).map((r) => {
        const ratings: MockUser["ratings"] = {};
        for (const id of SUBJECT_IDS) ratings[id] = emptyRating();
        ratings[subjectId] = { ...emptyRating(r.rating, 0), games: r.games };
        const isMe = r.id === me.id;
        const user: MockUser = isMe
          ? me
          : {
              id: r.id, username: r.username, name: r.name, avatarColor: r.avatarColor, region: r.region ?? "", school: "", joined: "",
              ratings, xp: 0, weeklyXp: 0, streak: 0, league: DEFAULT_LEAGUE, online: "offline", lastSeen: "", role: "student",
            };
        return { user, rating: r.rating, games: r.games, growth: r.growth ?? 0, provisional: false, rank: r.rank };
      }),
    [data, me, subjectId],
  );
}
