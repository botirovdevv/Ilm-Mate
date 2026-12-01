"use client";

/**
 * Weekly XP leagues on the real backend (NEXT_PUBLIC_USE_MOCK=0) — REST /api/leagues (backend/CLAUDE.md).
 * `lib/api/index.ts` picks these or the mock versions once at module load; screens use `useLeague` / `useLeagueHistory`.
 */
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/backend";
import type { LeagueHistoryItem, LeagueStanding } from "@/lib/types/events";

export const LEAGUE_KEYS = { me: ["league", "me"] as const, history: ["league", "history"] as const };

export function useLeagueServer(): LeagueStanding | undefined {
  const { data } = useQuery({ queryKey: LEAGUE_KEYS.me, queryFn: () => apiGet<LeagueStanding>("/leagues/me"), staleTime: 0, refetchInterval: 60_000 });
  return data;
}

export function useLeagueHistoryServer(): LeagueHistoryItem[] {
  const { data } = useQuery({ queryKey: LEAGUE_KEYS.history, queryFn: () => apiGet<LeagueHistoryItem[]>("/leagues/history?limit=20") });
  return data ?? [];
}
