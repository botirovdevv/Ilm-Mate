import type { DuelMode, PlayerSummary, Question } from "@/lib/types/domain";
import type { DuelEndPayload, PlayerQuestionResult } from "@/lib/types/events";
import { SEED_DUELS } from "@/mocks/db/world";

/** A finished duel with everything Review needs (mock stand-in for GET /duels/:id). */
export interface DuelRecord {
  duelId: string;
  mode: DuelMode;
  subjectId: string;
  rated: boolean;
  me: PlayerSummary;
  opponent: PlayerSummary;
  questions: { question: Question; me: PlayerQuestionResult; opponent: PlayerQuestionResult }[];
  end: DuelEndPayload;
  finishedAt: number;
}

const KEY = "ilm-mate:duels";

function readAll(): DuelRecord[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]") as DuelRecord[];
  } catch {
    return [];
  }
}

export function saveDuelRecord(record: DuelRecord) {
  try {
    const all = [record, ...readAll().filter((r) => r.duelId !== record.duelId)].slice(0, 30);
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* storage unavailable — review just won't persist */
  }
}

export function getDuelRecord(id: string): DuelRecord | undefined {
  return readAll().find((r) => r.duelId === id) ?? SEED_DUELS.find((r) => r.duelId === id);
}

/** Played duels (local) followed by seeded history, newest first. */
export function listDuelRecords(): DuelRecord[] {
  return [...readAll(), ...SEED_DUELS].sort((a, b) => b.finishedAt - a.finishedAt);
}

/** Local/seeded record first; in real-backend mode fall back to GET /api/duels/:id. */
export async function fetchDuelRecord(id: string): Promise<DuelRecord | undefined> {
  const local = getDuelRecord(id);
  if (local) return local;
  const { USE_BACKEND, apiGet } = await import("@/lib/backend");
  if (!USE_BACKEND) return undefined;
  try {
    return await apiGet<DuelRecord>(`/duels/${id}`);
  } catch {
    return undefined;
  }
}
