"use client";

/**
 * Moderation queue, bans, admin panel and reports on the real backend (REST /api/mod/*, /api/admin/*, /api/reports).
 * `lib/api/moderation.ts` picks these or the mock versions once at module load.
 */
import { useQuery } from "@tanstack/react-query";
import { ApiError, apiGet, apiPost, apiRequest } from "@/lib/backend";
import { getQueryClient } from "@/lib/query-client";
import type {
  AdminStats,
  AdminUserRow,
  ModDuelActionPayload,
  ModFlaggedDuel,
  ModLogEntry,
  ModPendingQuestion,
  ModReportActionPayload,
  ModReportItem,
  ModSummary,
  ModUserRef,
  ModPendingRoom,
  ModQuestionDecision,
  PlatformRole,
  ReportPayload,
} from "@/lib/types/events";

const qc = () => getQueryClient();
export const MOD_KEYS = {
  all: ["mod"] as const,
  summary: ["mod", "summary"] as const,
  reports: (status: string) => ["mod", "reports", status] as const,
  duels: ["mod", "duels"] as const,
  questions: ["mod", "questions"] as const,
  rooms: ["mod", "rooms"] as const,
  log: ["mod", "log"] as const,
  admin: ["mod", "admin"] as const,
  adminUsers: (q: string) => ["mod", "admin", "users", q] as const,
};
const refresh = () => qc().invalidateQueries({ queryKey: MOD_KEYS.all });
/** 403 = not staff: don't retry, the screen shows "no access". */
const noRetry403 = (n: number, e: unknown) => !(e instanceof ApiError && (e.status === 403 || e.status === 401)) && n < 2;

export function modErrorText(e: unknown): string {
  const code = e instanceof ApiError ? e.body.error : null;
  switch (code) {
    case "forbidden": return "Ruxsat yo‘q";
    case "own": return "O‘zingizga nisbatan mumkin emas";
    case "no_open_reports": return "Ochiq shikoyat qolmagan";
    case "no_author": return "Muallif yo‘q (platforma savoli)";
    case "not_removable": return "Bu turdagi nishonni o‘chirib bo‘lmaydi";
    case "already_reviewed": return "Allaqachon ko‘rib chiqilgan";
    case "not_banned": return "Bloklanmagan";
    case "user_not_found": return "Foydalanuvchi topilmadi";
    case "not_found": return "Topilmadi";
    case "too_many_reports": return "Juda ko‘p shikoyat. Keyinroq urinib ko‘ring";
    default: return "Xatolik yuz berdi";
  }
}

/** True while the request failed with 403/401 (the viewer isn't staff / admin). */
const denied = (e: unknown) => e instanceof ApiError && (e.status === 403 || e.status === 401);

export function useModSummaryServer() {
  const { data, error } = useQuery({ queryKey: MOD_KEYS.summary, queryFn: () => apiGet<ModSummary>("/mod/summary"), retry: noRetry403, refetchInterval: 30_000 });
  return { summary: data ?? null, denied: denied(error) };
}

export function useModReportsServer(status: "open" | "all") {
  const { data, isLoading, error } = useQuery({ queryKey: MOD_KEYS.reports(status), queryFn: () => apiGet<ModReportItem[]>(`/mod/reports?status=${status}&limit=200`), retry: noRetry403 });
  return { items: data ?? [], loading: isLoading, denied: denied(error) };
}

export function useFlaggedDuelsServer() {
  const { data, isLoading } = useQuery({ queryKey: MOD_KEYS.duels, queryFn: () => apiGet<ModFlaggedDuel[]>("/mod/duels?limit=100"), retry: noRetry403 });
  return { items: data ?? [], loading: isLoading };
}

export function usePendingQuestionsServer() {
  const { data, isLoading } = useQuery({ queryKey: MOD_KEYS.questions, queryFn: () => apiGet<ModPendingQuestion[]>("/mod/questions"), retry: noRetry403 });
  return { items: data ?? [], loading: isLoading };
}

export function useModLogServer() {
  const { data, isLoading } = useQuery({ queryKey: MOD_KEYS.log, queryFn: () => apiGet<ModLogEntry[]>("/mod/log?limit=200"), retry: noRetry403 });
  return { items: data ?? [], loading: isLoading };
}

export async function actOnReports(p: ModReportActionPayload) {
  try {
    return await apiPost<{ closed: number; status: string }>("/mod/reports/action", p);
  } finally {
    void refresh();
  }
}
export async function actOnFlag(duelId: string, userId: string, p: ModDuelActionPayload) {
  try {
    await apiPost(`/mod/duels/${duelId}/${userId}`, p);
  } finally {
    void refresh();
  }
}
export function usePendingRoomsServer() {
  const { data, isLoading } = useQuery({ queryKey: MOD_KEYS.rooms, queryFn: () => apiGet<ModPendingRoom[]>("/mod/rooms"), retry: noRetry403 });
  return { items: data ?? [], loading: isLoading };
}
export async function decideRoom(code: string, approve: boolean) {
  try {
    await apiPost(`/mod/rooms/${encodeURIComponent(code)}`, { action: approve ? "approve" : "reject" });
  } finally {
    void refresh();
  }
}
export async function decideQuestion(id: string, approve: boolean, extra: Omit<ModQuestionDecision, "action"> = {}) {
  try {
    await apiPost(`/mod/questions/${encodeURIComponent(id)}`, { action: approve ? "approve" : "reject", ...extra });
  } finally {
    void refresh();
  }
}
export async function warnUser(userId: string, reason: string) {
  try {
    await apiPost(`/mod/users/${userId}/warn`, { reason });
  } finally {
    void refresh();
  }
}
/** days null = permanent. */
export async function banUser(userId: string, days: number | null, reason: string) {
  try {
    await apiPost(`/mod/users/${userId}/ban`, { days, reason });
  } finally {
    void refresh();
  }
}
export async function unbanUser(userId: string) {
  try {
    await apiRequest("DELETE", `/mod/users/${userId}/ban`);
  } finally {
    void refresh();
  }
}

// ---------- admin ----------
export function useAdminStatsServer() {
  const { data, error } = useQuery({ queryKey: [...MOD_KEYS.admin, "stats"], queryFn: () => apiGet<AdminStats>("/admin/stats"), retry: noRetry403 });
  return { stats: data ?? null, denied: denied(error) };
}
export function useAdminUsersServer(q: string) {
  const { data, isLoading } = useQuery({
    queryKey: MOD_KEYS.adminUsers(q),
    queryFn: () => apiGet<AdminUserRow[]>(`/admin/users?limit=100${q ? `&q=${encodeURIComponent(q)}` : ""}`),
    retry: noRetry403,
    placeholderData: (prev) => prev,
  });
  return { users: data ?? [], loading: isLoading };
}
export async function setUserRole(userId: string, role: PlatformRole) {
  try {
    return await apiPost<ModUserRef>(`/admin/users/${userId}/role`, { role });
  } finally {
    void refresh();
  }
}

// ---------- reports (any signed-in user) ----------
export async function reportServer(target: string, targetType: ReportPayload["targetType"], reason: string, context?: ReportPayload["context"], category?: ReportPayload["category"]) {
  try {
    await apiPost("/reports", { targetType, targetId: target, reason, ...(context ? { context } : {}), ...(category ? { category } : {}) });
  } catch (e) {
    // Fire-and-forget from the screens (they already said "sent"); log so it isn't silent in dev.
    console.warn("report failed", modErrorText(e));
  }
}
