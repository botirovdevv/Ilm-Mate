"use client";

/** Community questions (PRD §5.5): REST /api/questions. A sent question waits for a moderator before it enters duels. */
import { useQuery } from "@tanstack/react-query";
import { ApiError, USE_BACKEND, apiGet, apiPost, apiRequest } from "@/lib/backend";
import { getQueryClient } from "@/lib/query-client";
import type { MyQuestion, QuestionSubmitPayload } from "@/lib/types/events";

const KEY = ["questions", "mine"] as const;

export function useMyQuestions() {
  const { data, isLoading } = useQuery({ queryKey: KEY, queryFn: () => apiGet<MyQuestion[]>("/questions/mine"), enabled: USE_BACKEND });
  return { items: data ?? [], loading: USE_BACKEND && isLoading };
}

export function useBankStats() {
  const { data } = useQuery({ queryKey: ["questions", "stats"], queryFn: () => apiGet<{ subjectId: string; origin: string; n: number }[]>("/questions/stats"), enabled: USE_BACKEND });
  return data ?? [];
}

export async function submitQuestion(p: QuestionSubmitPayload) {
  const q = await apiPost<MyQuestion>("/questions", p);
  await getQueryClient().invalidateQueries({ queryKey: ["questions"] });
  return q;
}

export async function withdrawQuestion(id: string) {
  await apiRequest("DELETE", `/questions/${encodeURIComponent(id)}`);
  await getQueryClient().invalidateQueries({ queryKey: ["questions"] });
}

export function questionErrorText(e: unknown) {
  const code = e instanceof ApiError ? e.body.error : undefined;
  switch (code) {
    case "duplicate_question":
      return "Bunday savol bazada allaqachon bor";
    case "duplicate_options":
      return "Variantlar bir-biridan farq qilishi kerak";
    case "too_many_pending":
      return "Tekshiruvni kutayotgan savollaringiz ko‘p (20). Avval ular ko‘rib chiqilsin";
    case "too_many_requests":
      return "Bir soatda juda ko‘p savol yubordingiz. Keyinroq urinib ko‘ring";
    case "invalid_input":
      return "Maydonlarni tekshiring: savol 10+ belgi, izoh 10+ belgi, manba havolasi https:// bilan";
    default:
      return "Yuborib bo‘lmadi. Qayta urinib ko‘ring";
  }
}
