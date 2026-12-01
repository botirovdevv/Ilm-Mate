"use client";

/**
 * Tournaments on the real backend (REST /api/tournaments + live `tournament.updated` / `tournament.paired`).
 * `lib/api/tournaments.ts` picks these or the mock versions once at module load.
 */
import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { io } from "socket.io-client";
import { ApiError, apiGet, apiPost, apiRequest, ensureLogin } from "@/lib/backend";
import { getQueryClient } from "@/lib/query-client";
import type { TournamentCreatePayload, TournamentDetail, TournamentInfo, TournamentPairedPayload } from "@/lib/types/events";

const qc = () => getQueryClient();
export const TOURNAMENT_KEYS = {
  all: ["tournaments"] as const,
  list: (scope: string) => ["tournaments", "list", scope] as const,
  detail: (id: string) => ["tournaments", "detail", id] as const,
};
const refreshAll = () => qc().invalidateQueries({ queryKey: TOURNAMENT_KEYS.all });

export function tournamentErrorText(e: unknown): string {
  const code = e instanceof ApiError ? e.body.error : null;
  switch (code) {
    case "closed": return "Ro‘yxatdan o‘tish yopilgan";
    case "full": return "O‘rinlar to‘lgan";
    case "members_only": return "Faqat guruh (sinf) a’zolari uchun";
    case "not_class_teacher": return "Faqat sinf o‘qituvchisi sinf turnirini yaratadi";
    case "class_not_found": return "Sinf topilmadi";
    case "rating_low": return `Reyting kamida ${(e as ApiError).body.minRating} bo‘lishi kerak`;
    case "rating_high": return `Reyting ${(e as ApiError).body.maxRating} dan oshmasligi kerak`;
    case "starts_too_soon": return "Boshlanish vaqti kamida 1 daqiqa keyin bo‘lsin";
    case "starts_too_late": return "Boshlanish vaqti 60 kundan uzoq";
    case "bad_rating_range": return "Minimal reyting maksimaldan kichik bo‘lsin";
    case "too_many_tournaments": return "Kelgusi turnirlaringiz juda ko‘p (10 ta)";
    case "not_admin": return "Faqat guruh adminlari turnir yaratadi";
    case "forbidden": return "Ruxsat yo‘q";
    case "invalid_input": return "Ma’lumotlarni tekshiring";
    default: return "Xatolik yuz berdi";
  }
}

export function useTournamentsServer(community?: string): { list: TournamentInfo[]; loading: boolean } {
  const scope = community ? `c:${community}` : "all";
  const { data, isLoading } = useQuery({
    queryKey: TOURNAMENT_KEYS.list(scope),
    queryFn: () => apiGet<TournamentInfo[]>(`/tournaments?status=all&limit=100${community ? `&community=${encodeURIComponent(community)}` : ""}`),
    staleTime: 15_000,
  });
  return { list: data ?? [], loading: isLoading };
}

export function useTournamentServer(id: string): { detail: TournamentDetail | null; loading: boolean; missing: boolean } {
  const { data, isLoading, error } = useQuery({
    queryKey: TOURNAMENT_KEYS.detail(id),
    queryFn: () => apiGet<TournamentDetail>(`/tournaments/${encodeURIComponent(id)}`),
    retry: (n, e) => !(e instanceof ApiError && e.status === 404) && n < 2,
  });
  return { detail: data ?? null, loading: isLoading, missing: error instanceof ApiError && error.status === 404 };
}

/** Joins (true) or leaves / pauses (false); updates the caches. */
export async function setRegisteredServer(id: string, on: boolean) {
  const info = await apiPost<TournamentInfo>(`/tournaments/${id}/${on ? "join" : "withdraw"}`, {});
  qc().setQueryData<TournamentDetail>(TOURNAMENT_KEYS.detail(id), (d) => (d ? { ...d, ...info } : d));
  void refreshAll();
  return info;
}

export async function createTournamentServer(input: TournamentCreatePayload) {
  const info = await apiPost<TournamentInfo>("/tournaments", input);
  void refreshAll();
  return info;
}

export async function cancelTournamentServer(id: string) {
  await apiRequest("DELETE", `/tournaments/${id}`);
  void refreshAll();
}

/**
 * Live tournament page: watches the tournament (in a live arena that also means "ready to be paired"),
 * keeps the detail cache in sync and calls `onPaired` when one of my games starts.
 */
export function useTournamentLiveServer(id: string, onPaired: (p: TournamentPairedPayload) => void) {
  const handler = useRef(onPaired);
  useEffect(() => {
    handler.current = onPaired;
  });
  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_SOCKET_URL;
    if (!id || !url) return;
    let closed = false;
    let off = () => {};
    void ensureLogin()
      .then((token) => {
        if (closed) return;
        const s = io(url, { transports: ["websocket"], auth: { token } });
        const watch = () => s.emit("tournament.watch", { tournamentId: id });
        s.on("connect", watch);
        s.on("tournament.updated", (d: TournamentDetail) => {
          if (d.id !== id) return;
          qc().setQueryData(TOURNAMENT_KEYS.detail(id), d);
        });
        s.on("tournament.paired", (p: TournamentPairedPayload) => p.tournamentId === id && handler.current(p));
        off = () => {
          s.emit("tournament.unwatch", { tournamentId: id });
          s.disconnect();
        };
      })
      .catch(() => {});
    return () => {
      closed = true;
      off();
    };
  }, [id]);
}
