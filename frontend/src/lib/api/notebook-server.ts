"use client";

/**
 * AI Notebook on the real backend (NEXT_PUBLIC_USE_MOCK=0) — REST /api/notebooks (backend/CLAUDE.md).
 * `lib/api/index.ts` picks these or the mock versions once at module load, so screens keep the same hooks.
 * Server rows are mapped to the mock `Notebook` / `Source` / `GeneratedQuiz` shapes; my notebooks get `ownerId: ME_ID`.
 */
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { ApiError, apiGet, apiPost, apiRequest, apiUpload } from "@/lib/backend";
import { getQueryClient } from "@/lib/query-client";
import { ME_ID } from "@/mocks/db/users";
import type { GeneratedQuiz, Notebook, Source } from "@/mocks/db/world";
import type { DifficultyLabel } from "@/lib/types/domain";
import type {
  NotebookAnswer, NotebookAskKind, NotebookInfo, NotebookQuizInfo, NotebookSourceInfo, NotebookUsage,
} from "@/lib/types/events";
import type { AnswerPart } from "./notebook";

const KEYS = {
  mine: ["notebooks", "mine"] as const,
  catalog: ["notebooks", "public"] as const,
  one: (id: string) => ["notebook", id] as const,
  usage: ["notebooks", "usage"] as const,
};
const qc = () => getQueryClient();

// ---------- Mapping ----------
const toSource = (s: NotebookSourceInfo): Source => ({
  id: s.id,
  name: s.name,
  kind: s.kind,
  pages: s.pages,
  status: s.status,
  included: s.included,
  ...(s.error ? { error: s.error } : {}),
});
const toQuiz = (q: NotebookQuizInfo): GeneratedQuiz => ({
  id: q.id,
  title: q.title,
  questionIds: q.questions.map((x) => x.id),
  questions: q.questions,
  level: q.level,
  source: q.source,
  createdAt: q.createdAt,
});
const toNotebook = (n: NotebookInfo): Notebook => ({
  id: n.id,
  title: n.title,
  subjectId: n.subjectId,
  color: n.color,
  visibility: n.visibility,
  ownerId: n.isMine ? ME_ID : n.owner.id,
  ownerName: n.owner.name,
  sources: n.sources.map(toSource),
  quizzes: n.quizzes.map(toQuiz),
  updatedAt: n.updatedAt,
  collaborators: [],
});

/** Keeps the single-notebook cache and the "mine" list in step after a mutation. */
function put(info: NotebookInfo) {
  const nb = toNotebook(info);
  qc().setQueryData<Notebook>(KEYS.one(nb.id), nb);
  if (info.isMine) qc().setQueryData<Notebook[]>(KEYS.mine, (list) => (list ? [nb, ...list.filter((x) => x.id !== nb.id)] : list));
  return nb;
}
function editCached(id: string, fn: (nb: Notebook) => Notebook) {
  qc().setQueryData<Notebook>(KEYS.one(id), (nb) => (nb ? fn(nb) : nb));
  qc().setQueryData<Notebook[]>(KEYS.mine, (list) => list?.map((x) => (x.id === id ? fn(x) : x)));
}
const refresh = (id: string) => {
  void qc().invalidateQueries({ queryKey: KEYS.one(id) });
  void qc().invalidateQueries({ queryKey: KEYS.mine });
  void qc().invalidateQueries({ queryKey: KEYS.usage });
};

// ---------- Reads ----------
/** My notebooks + other people's public ones (the catalog tab), like the mock list. */
export function useNotebooksServer(): Notebook[] {
  const mine = useQuery({ queryKey: KEYS.mine, queryFn: async () => (await apiGet<NotebookInfo[]>("/notebooks")).map(toNotebook) });
  const catalog = useQuery({ queryKey: KEYS.catalog, queryFn: async () => (await apiGet<NotebookInfo[]>("/notebooks?scope=public")).map(toNotebook) });
  return useMemo(() => [...(mine.data ?? []), ...(catalog.data ?? [])], [mine.data, catalog.data]);
}

function notebookQuery(id: string) {
  return {
    queryKey: KEYS.one(id),
    queryFn: async () => {
      try {
        return toNotebook(await apiGet<NotebookInfo>(`/notebooks/${id}`));
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return null;
        throw e;
      }
    },
    retry: false,
  };
}
export function useNotebookServer(id: string): Notebook | undefined {
  return useQuery(notebookQuery(id)).data ?? undefined;
}
/** false while the notebook is still loading (the page shows a spinner instead of "not found"). */
export function useNotebookLoadedServer(id: string): boolean {
  return !useQuery(notebookQuery(id)).isPending;
}

export function useNotebookUsageServer(): NotebookUsage | undefined {
  return useQuery({ queryKey: KEYS.usage, queryFn: () => apiGet<NotebookUsage>("/notebooks/usage") }).data;
}

// ---------- Notebook mutations ----------
export async function createNotebookServer(title: string, subjectId: string): Promise<string> {
  return put(await apiPost<NotebookInfo>("/notebooks", { title, subjectId })).id;
}
export async function copyNotebookServer(id: string): Promise<string> {
  const nb = put(await apiPost<NotebookInfo>(`/notebooks/${id}/copy`, {}));
  void qc().invalidateQueries({ queryKey: KEYS.usage });
  return nb.id;
}
export function updateNotebookServer(id: string, patch: Partial<Notebook>) {
  const body: Record<string, unknown> = {};
  if (patch.title !== undefined) body.title = patch.title;
  if (patch.visibility !== undefined) body.visibility = patch.visibility;
  if (patch.subjectId !== undefined) body.subjectId = patch.subjectId;
  editCached(id, (nb) => ({ ...nb, ...patch, updatedAt: Date.now() }));
  apiRequest<NotebookInfo>("PATCH", `/notebooks/${id}`, body).then(put, () => refresh(id));
}
export async function deleteNotebookServer(id: string) {
  await apiRequest("DELETE", `/notebooks/${id}`);
  qc().setQueryData<Notebook[]>(KEYS.mine, (list) => list?.filter((x) => x.id !== id));
  qc().removeQueries({ queryKey: KEYS.one(id) });
  void qc().invalidateQueries({ queryKey: KEYS.usage });
}

// ---------- Sources ----------
const MB = 1024 * 1024;
/** Uzbek message for an upload / quota error from the API. */
export function sourceErrorText(e: unknown): string {
  if (!(e instanceof ApiError)) return "Tarmoq xatosi — qayta urinib ko‘ring";
  const b = e.body as { maxBytes?: number; quotaBytes?: number; usedBytes?: number; maxSources?: number };
  switch (e.body.error) {
    case "file_too_large":
      return `Fayl juda katta (${Math.round((b.maxBytes ?? 0) / MB)} MB gacha)`;
    case "quota_exceeded":
      return `Joy tugadi: ${Math.round((b.usedBytes ?? 0) / MB)} / ${Math.round((b.quotaBytes ?? 0) / MB)} MB ishlatilgan`;
    case "unsupported_type":
      return "Faqat PDF, DOCX, TXT yoki rasm (PNG/JPG)";
    case "too_many_sources":
      return `Bitta notebookda ${b.maxSources ?? 50} tagacha manba`;
    default:
      return "Faylni yuklab bo‘lmadi";
  }
}

/** Upload with a "processing" placeholder row; the server extracts + indexes before answering. Throws on failure. */
export async function uploadSourceServer(nbId: string, file: File): Promise<Source> {
  const tmp = `tmp-${Math.random().toString(36).slice(2, 9)}`;
  const isPdf = file.name.toLowerCase().endsWith(".pdf");
  editCached(nbId, (nb) => ({ ...nb, sources: [...nb.sources, { id: tmp, name: file.name, kind: isPdf ? "pdf" : "text", pages: 0, status: "processing", included: true }] }));
  try {
    const form = new FormData();
    form.append("file", file, file.name);
    const src = toSource(await apiUpload<NotebookSourceInfo>(`/notebooks/${nbId}/sources`, form));
    editCached(nbId, (nb) => ({ ...nb, sources: nb.sources.map((s) => (s.id === tmp ? src : s)) }));
    return src;
  } catch (e) {
    editCached(nbId, (nb) => ({ ...nb, sources: nb.sources.filter((s) => s.id !== tmp) }));
    throw e;
  } finally {
    refresh(nbId);
  }
}

export async function addTextSourceServer(nbId: string, name: string, text: string): Promise<Source> {
  const src = toSource(await apiPost<NotebookSourceInfo>(`/notebooks/${nbId}/sources/text`, { name: name || undefined, text }));
  editCached(nbId, (nb) => ({ ...nb, sources: [...nb.sources, src] }));
  refresh(nbId);
  return src;
}

export function patchSourceServer(nbId: string, sid: string, patch: Partial<Source>) {
  const body: Record<string, unknown> = {};
  if (patch.included !== undefined) body.included = patch.included;
  if (patch.name !== undefined) body.name = patch.name;
  editCached(nbId, (nb) => ({ ...nb, sources: nb.sources.map((s) => (s.id === sid ? { ...s, ...patch } : s)) }));
  apiRequest("PATCH", `/notebooks/${nbId}/sources/${sid}`, body).catch(() => refresh(nbId));
}

export function removeSourceServer(nbId: string, sid: string) {
  editCached(nbId, (nb) => ({ ...nb, sources: nb.sources.filter((s) => s.id !== sid) }));
  apiRequest("DELETE", `/notebooks/${nbId}/sources/${sid}`).finally(() => refresh(nbId));
}

// ---------- RAG ----------
/** Server answer → the chat panel's parts; citation numbers become the cited source's 1-based position. */
export async function askNotebookServer(nb: Notebook, question: string, kind: NotebookAskKind, tutor: boolean): Promise<AnswerPart[]> {
  const ans = await apiPost<NotebookAnswer>(`/notebooks/${nb.id}/ask`, { question, kind, tutor });
  const index = new Map(nb.sources.map((s, i) => [s.id, i + 1]));
  return ans.parts.map((p) => {
    const c = p.cite ? ans.citations.find((x) => x.n === p.cite) : undefined;
    const cite = c ? index.get(c.sourceId) : undefined;
    const where = c?.page ? ` (${c.page}-bet)` : "";
    return cite ? { text: p.text + where, cite } : { text: p.text };
  });
}

export async function generateQuizServer(nbId: string, count: number, level?: DifficultyLabel): Promise<{ id: string; count: number }> {
  const quiz = toQuiz(await apiPost<NotebookQuizInfo>(`/notebooks/${nbId}/quiz`, { count, level }));
  editCached(nbId, (nb) => ({ ...nb, quizzes: [quiz, ...nb.quizzes] }));
  refresh(nbId);
  return { id: quiz.id, count: quiz.questions?.length ?? quiz.questionIds.length };
}
