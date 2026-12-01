"use client";

/**
 * Daily (async) duels on the real backend (NEXT_PUBLIC_USE_MOCK=0) — REST /api/daily, see backend/CLAUDE.md.
 * Mock mode keeps using `useDaily` / `finishDaily` from lib/api.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiGet, apiPost } from "@/lib/backend";
import type { AnswerSubmitPayload, DailyAnswerResponse, DailyCreatePayload, DailyDuelInfo, DailyNextResponse } from "@/lib/types/events";

export const dailyKey = (status: "active" | "done") => ["daily", status] as const;

export function useDailyServer(status: "active" | "done") {
  const { data, isLoading, error } = useQuery({
    queryKey: dailyKey(status),
    queryFn: () => apiGet<DailyDuelInfo[]>(`/daily?status=${status}`),
    refetchInterval: 30_000,
  });
  return { list: data ?? [], isLoading, error };
}

export function useRefreshDaily() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ["daily"] });
}

export const createDailyDuel = (p: DailyCreatePayload) => apiPost<DailyDuelInfo>("/daily", p);
export const fetchDailyDuel = (id: string) => apiGet<DailyDuelInfo>(`/daily/${id}`);
export const nextDailyQuestion = (id: string) => apiPost<DailyNextResponse>(`/daily/${id}/next`, {});
export const answerDaily = (id: string, p: AnswerSubmitPayload) => apiPost<DailyAnswerResponse>(`/daily/${id}/answer`, p);
export const dailyFocusLost = (id: string) => apiPost<{ ok: true }>(`/daily/${id}/focus-lost`, {});
export const resignDaily = (id: string) => apiPost<DailyDuelInfo>(`/daily/${id}/resign`, {});
/** Nudge the opponent; 429 `too_soon` with `retryAt` (epoch ms) inside the 6 h window. */
export const remindDailyDuel = (id: string) => apiPost<DailyDuelInfo>(`/daily/${id}/remind`, {});

/** Uzbek error text for the create form. */
export function dailyErrorText(code: string | undefined) {
  switch (code) {
    case "user_not_found":
      return "Bunday foydalanuvchi topilmadi";
    case "own":
      return "O‘zingizga taklif yubora olmaysiz";
    case "too_many_daily":
      return "Faol kunlik duellar juda ko‘p";
    case "opponent_busy":
      return "Raqibda faol duellar juda ko‘p";
    case "not_waiting":
      return "Hozir eslatib bo‘lmaydi";
    case "bot":
      return "Botga eslatma yuborilmaydi";
    default:
      return "Server bilan aloqa yo‘q";
  }
}
