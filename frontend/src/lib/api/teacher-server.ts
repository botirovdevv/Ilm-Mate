"use client";

/**
 * Teacher classes + assignments on the real backend (NEXT_PUBLIC_USE_MOCK=0) — REST /api/teacher, /api/classes,
 * /api/assignments (backend/CLAUDE.md → "Teacher classes"). `lib/api/teacher.ts` picks these or the mock versions once
 * at module load. Cache keys start with "classes" or "assignments"; mutations and live `assignment` notifications
 * invalidate them.
 */
import { useQuery } from "@tanstack/react-query";
import { ApiError, apiGet, apiPost, apiRequest } from "@/lib/backend";
import { getQueryClient } from "@/lib/query-client";
import type {
  AssignmentAnswerPayload,
  AssignmentAnswerResponse,
  AssignmentCreatePayload,
  AssignmentInfo,
  AssignmentNextResponse,
  AssignmentStudentResult,
  AttemptResult,
  ChallengeInfo,
  ClassAnalytics,
  ClassInfo,
  ClassLeaderRow,
  ClassMatchCreatePayload,
  ClassMatchInfo,
  ClassStudent,
} from "@/lib/types/events";
import type { DuelMode, Question } from "@/lib/types/domain";

const qc = () => getQueryClient();
export const TEACHER_KEYS = {
  classes: ["classes"] as const,
  list: (role: string) => ["classes", "list", role] as const,
  students: (id: string) => ["classes", "students", id] as const,
  assignments: (id: string) => ["classes", "assignments", id] as const,
  analytics: (id: string) => ["classes", "analytics", id] as const,
  board: (id: string) => ["classes", "board", id] as const,
  assignment: (id: string) => ["assignments", "one", id] as const,
  attempts: (id: string) => ["assignments", "attempts", id] as const,
  results: (id: string) => ["assignments", "results", id] as const,
  bank: (subjectId: string) => ["teacher-bank", subjectId] as const,
  matches: (id: string) => ["classes", "matches", id] as const,
};
export const refreshTeacher = () => {
  void qc().invalidateQueries({ queryKey: ["classes"] });
  void qc().invalidateQueries({ queryKey: ["assignments"] });
};

/** Uzbek message for a failed class / assignment request. */
export function teacherErrorText(e: unknown): string {
  if (!(e instanceof ApiError)) return "Tarmoq xatosi — qayta urinib ko‘ring";
  return (
    {
      not_teacher: "Avval o‘qituvchi rejimini yoqing",
      not_found: "Topilmadi — kodni tekshiring",
      own_class: "Bu o‘zingizning sinfingiz",
      teacher_cannot_leave: "O‘qituvchi sinfdan chiqa olmaydi",
      not_member: "U sinfda emas",
      too_many_classes: "Sinflar soni chegarasiga yetdingiz (20)",
      bad_due: "Muddat kelajakda bo‘lishi kerak",
      no_questions: "Kamida bitta savol tanlang",
      unknown_questions: "Ba’zi savollar topilmadi",
      too_many_questions: "Ko‘pi bilan 50 ta savol",
      quiz_not_found: "Notebook testi topilmadi",
      past_due: "Topshiriq muddati tugagan",
      no_attempts_left: "Urinishlar tugadi",
      no_attempt: "Topshiriq hali boshlanmagan",
      teacher: "O‘qituvchi topshiriqni yecha olmaydi",
      user_not_found: "Foydalanuvchi sinfda topilmadi",
      forbidden: "Ruxsat yo‘q",
      adult_only: "O‘qituvchi rejimi faqat 18 yoshdan kattalar uchun. Sozlamalar → Profil’da tug‘ilgan yilingizni kiriting",
      invalid_input: "Ma’lumotlarni tekshiring",
      no_pairs: "Juftlash uchun kamida 2 ta bo‘sh o‘quvchi kerak",
      same_student: "Bir o‘quvchini o‘zi bilan juftlab bo‘lmaydi",
      student_busy: "O‘quvchilardan biri boshqa duelga tayinlangan",
      not_pending: "Duel allaqachon boshlangan yoki tugagan",
    } as Record<string, string>
  )[String(e.body.error)] ?? "Xatolik yuz berdi";
}

// ---------- reads ----------
export function useClassesServer(role: "teacher" | "student"): ClassInfo[] | undefined {
  return useQuery({ queryKey: TEACHER_KEYS.list(role), queryFn: () => apiGet<ClassInfo[]>(`/classes?role=${role}`) }).data;
}
export function useAssignmentsServer(classId: string | undefined): AssignmentInfo[] {
  return (
    useQuery({ queryKey: TEACHER_KEYS.assignments(classId ?? ""), queryFn: () => apiGet<AssignmentInfo[]>(`/classes/${classId}/assignments`), enabled: !!classId, refetchInterval: 60_000 })
      .data ?? EMPTY
  );
}
const EMPTY: never[] = [];
export function useClassStudentsServer(classId: string | undefined): ClassStudent[] | undefined {
  return useQuery({ queryKey: TEACHER_KEYS.students(classId ?? ""), queryFn: () => apiGet<ClassStudent[]>(`/classes/${classId}/students`), enabled: !!classId }).data;
}
export function useClassAnalyticsServer(classId: string | undefined): ClassAnalytics | undefined {
  return useQuery({ queryKey: TEACHER_KEYS.analytics(classId ?? ""), queryFn: () => apiGet<ClassAnalytics>(`/classes/${classId}/analytics`), enabled: !!classId }).data;
}
export function useClassLeaderboardServer(classId: string | undefined): ClassLeaderRow[] | undefined {
  return useQuery({ queryKey: TEACHER_KEYS.board(classId ?? ""), queryFn: () => apiGet<ClassLeaderRow[]>(`/classes/${classId}/leaderboard`), enabled: !!classId }).data;
}
/** undefined = loading, null = not found / no access. */
export function useAssignmentServer(id: string): AssignmentInfo | null | undefined {
  const q = useQuery({
    queryKey: TEACHER_KEYS.assignment(id),
    queryFn: async () => {
      try {
        return await apiGet<AssignmentInfo>(`/assignments/${id}`);
      } catch (e) {
        if (e instanceof ApiError && (e.status === 404 || e.status === 403)) return null;
        throw e;
      }
    },
  });
  return q.data;
}
export function useMyAttemptsServer(id: string, enabled = true): AttemptResult[] {
  return useQuery({ queryKey: TEACHER_KEYS.attempts(id), queryFn: () => apiGet<AttemptResult[]>(`/assignments/${id}/attempts`), enabled }).data ?? EMPTY;
}
export function useAssignmentResultsServer(id: string | undefined): AssignmentStudentResult[] | undefined {
  return useQuery({ queryKey: TEACHER_KEYS.results(id ?? ""), queryFn: () => apiGet<AssignmentStudentResult[]>(`/assignments/${id}/results`), enabled: !!id }).data;
}
export function useBankQuestionsServer(subjectId: string): Question[] {
  return useQuery({ queryKey: TEACHER_KEYS.bank(subjectId), queryFn: () => apiGet<Question[]>(`/teacher/questions?subject=${subjectId}`), staleTime: 5 * 60_000 }).data ?? EMPTY;
}

// ---------- writes ----------
const after = async <T,>(p: Promise<T>) => {
  const r = await p;
  refreshTeacher();
  return r;
};
export const enableTeacherServer = async () => {
  await apiPost<{ role: string }>("/teacher/enable", {});
  await qc().invalidateQueries({ queryKey: ["me"] });
};
export const createClassServer = (name: string, subjectId: string) => after(apiPost<ClassInfo>("/classes", { name, subjectId }));
export const joinClassServer = (code: string) => after(apiPost<ClassInfo>("/classes/join", { code }));
export const leaveClassServer = (id: string) => after(apiPost<{ ok: true }>(`/classes/${id}/leave`, {}));
export const deleteClassServer = (id: string) => after(apiRequest<{ ok: true }>("DELETE", `/classes/${id}`));
export const removeStudentServer = (classId: string, userId: string) => after(apiRequest<{ ok: true }>("DELETE", `/classes/${classId}/students/${userId}`));
export const createAssignmentServer = (classId: string, p: AssignmentCreatePayload) => after(apiPost<AssignmentInfo>(`/classes/${classId}/assignments`, p));
export const deleteAssignmentServer = (id: string) => after(apiRequest<{ ok: true }>("DELETE", `/assignments/${id}`));
// ---------- teacher-run class duels ----------
/** Teacher: pairs of the class with live scores (polled every 2 s while the tab is open). */
export function useClassMatchesServer(classId: string | undefined): ClassMatchInfo[] | undefined {
  return useQuery({ queryKey: TEACHER_KEYS.matches(classId ?? ""), queryFn: () => apiGet<ClassMatchInfo[]>(`/classes/${classId}/matches`), enabled: !!classId, refetchInterval: 2000 }).data;
}
export const createClassMatchesServer = async (classId: string, p: ClassMatchCreatePayload) => {
  const out = await apiPost<ClassMatchInfo[]>(`/classes/${classId}/matches`, p);
  void qc().invalidateQueries({ queryKey: TEACHER_KEYS.matches(classId) });
  return out;
};
export const cancelClassMatchServer = async (classId: string, matchId: string) => {
  await apiRequest<{ ok: true }>("DELETE", `/classes/${classId}/matches/${matchId}`);
  void qc().invalidateQueries({ queryKey: TEACHER_KEYS.matches(classId) });
};
export const getClassMatch = (matchId: string) => apiGet<ClassMatchInfo>(`/class-matches/${matchId}`);

export const challengeClassmateServer = (classId: string, opponent: string, mode: DuelMode) => apiPost<ChallengeInfo>(`/classes/${classId}/duel`, { opponent, mode });

// ---------- taking an assignment (server timer) ----------
const settled = <T extends { done: boolean }>(r: T) => {
  if (r.done) refreshTeacher();
  return r;
};
export const startAssignmentServer = async (id: string) => settled(await apiPost<AssignmentNextResponse>(`/assignments/${id}/start`, {}));
export const nextAssignmentServer = async (id: string) => settled(await apiPost<AssignmentNextResponse>(`/assignments/${id}/next`, {}));
export const answerAssignmentServer = async (id: string, p: AssignmentAnswerPayload) => settled(await apiPost<AssignmentAnswerResponse>(`/assignments/${id}/answer`, p));
export const assignmentFocusLostServer = (id: string) => apiPost<{ ok: true }>(`/assignments/${id}/focus-lost`, {}).catch(() => undefined);
