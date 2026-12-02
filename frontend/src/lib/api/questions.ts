"use client";

/**
 * Community questions (PRD §5.5): REST /api/questions. A sent question waits for a moderator before it enters duels
 * (staff questions go straight in). Mock mode keeps "my questions" in localStorage and drafts from the local bank.
 */
import { useQuery } from "@tanstack/react-query";
import { ApiError, USE_BACKEND, apiGet, apiPost, apiRequest } from "@/lib/backend";
import { getQueryClient } from "@/lib/query-client";
import { QUESTIONS_BY_SUBJECT } from "@/mocks/questions";
import type { MyQuestion, QuestionDraft, QuestionDraftPayload, QuestionDraftResponse, QuestionSubmitPayload } from "@/lib/types/events";

const KEY = ["questions", "mine"] as const;
const MOCK_KEY = "ilm-mate.my-questions";

function mockMine(): MyQuestion[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(MOCK_KEY) ?? "[]") as MyQuestion[];
  } catch {
    return [];
  }
}

export function useMyQuestions() {
  const { data, isLoading } = useQuery({ queryKey: KEY, queryFn: () => (USE_BACKEND ? apiGet<MyQuestion[]>("/questions/mine") : Promise.resolve(mockMine())) });
  return { items: data ?? [], loading: isLoading };
}

export function useBankStats() {
  const { data } = useQuery({
    queryKey: ["questions", "stats"],
    queryFn: () =>
      USE_BACKEND
        ? apiGet<{ subjectId: string; origin: string; n: number }[]>("/questions/stats")
        : Promise.resolve(Object.entries(QUESTIONS_BY_SUBJECT).map(([subjectId, list]) => ({ subjectId, origin: "verified", n: list.length }))),
  });
  return data ?? [];
}

export async function submitQuestion(p: QuestionSubmitPayload) {
  let q: MyQuestion;
  if (USE_BACKEND) q = await apiPost<MyQuestion>("/questions", p);
  else {
    q = {
      id: `c-${Math.random().toString(36).slice(2, 12)}`,
      subjectId: p.subjectId,
      topic: p.topic,
      stem: p.stem,
      status: "pending",
      origin: p.aiAssisted ? "ai" : "community",
      license: p.license,
      createdAt: Date.now(),
      timesAnswered: 0,
      timesCorrect: 0,
    };
    localStorage.setItem(MOCK_KEY, JSON.stringify([q, ...mockMine()]));
  }
  await getQueryClient().invalidateQueries({ queryKey: ["questions"] });
  return q;
}

export async function withdrawQuestion(id: string) {
  if (USE_BACKEND) await apiRequest("DELETE", `/questions/${encodeURIComponent(id)}`);
  else localStorage.setItem(MOCK_KEY, JSON.stringify(mockMine().filter((q) => q.id !== id)));
  await getQueryClient().invalidateQueries({ queryKey: ["questions"] });
}

/** AI drafts to edit before sending. Mock: random bank questions of the subject, after a short delay. */
export async function draftQuestions(p: QuestionDraftPayload): Promise<QuestionDraft[]> {
  if (USE_BACKEND) return (await apiPost<QuestionDraftResponse>("/questions/ai-draft", p)).drafts;
  await new Promise((r) => setTimeout(r, 1200));
  const pool = [...(QUESTIONS_BY_SUBJECT[p.subjectId] ?? [])].sort(() => Math.random() - 0.5).slice(0, p.count);
  return pool.map((q) => ({
    topic: p.topic?.trim() || q.topic,
    stem: q.stem,
    options: q.options.map((o) => o.text),
    correct: Math.max(0, q.options.findIndex((o) => q.correctAnswer.includes(o.id))),
    explanation: q.explanation,
  }));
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
      return "Juda ko‘p so‘rov yubordingiz. Keyinroq urinib ko‘ring";
    case "invalid_input":
      return "Maydonlarni tekshiring: savol 10+ belgi, izoh 10+ belgi, manba havolasi https:// bilan";
    case "ai_disabled":
      return "AI hozircha o‘chirilgan (serverda AI kaliti yo‘q). Savolni qo‘lda yozing";
    case "ai_failed":
      return "AI savol tuza olmadi. Mavzuni aniqroq yozib, qayta urinib ko‘ring";
    default:
      return "Bajarib bo‘lmadi. Qayta urinib ko‘ring";
  }
}
