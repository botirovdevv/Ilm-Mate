/**
 * Question provenance (content strategy PRD §5.5: verified / AI-generated / community + licence + source).
 * The backend sends `question.source` (origin, license, sourceName, sourceUrl); older records and mock questions
 * fall back to the id prefix.
 */
import type { QuestionSource } from "@/lib/types/domain";

export type ContentSource = "verified" | "ai" | "community";

export const CONTENT_SOURCES: Record<ContentSource, { label: string; tone: "ok" | "info" | "opp" }> = {
  verified: { label: "Tasdiqlangan", tone: "ok" },
  ai: { label: "AI yaratgan", tone: "info" },
  community: { label: "Hamjamiyat", tone: "opp" },
};

export interface Provenance {
  source: ContentSource;
  origin: string;
  license: string;
  url?: string;
}

const ORIGIN_TEXT: Record<ContentSource, string> = {
  verified: "Ilm-Mate savollar banki · o‘qituvchi/moderator tasdiqlagan",
  ai: "Foydalanuvchi manbasidan (Notebook)",
  community: "Hamjamiyat · moderator tekshirgan",
};

/** From the server's `source` when present; otherwise by id: notebook ("ai-", "nb-", "nbq-"), community ("c-"). */
export function questionProvenance(id: string, src?: QuestionSource): Provenance {
  if (src) return { source: src.origin, origin: src.sourceName ?? ORIGIN_TEXT[src.origin], license: src.license, url: src.sourceUrl };
  if (/^(ai|nb|nbq)[-_]/.test(id)) return { source: "ai", origin: ORIGIN_TEXT.ai, license: "Shaxsiy foydalanish" };
  if (/^c[-_]/.test(id)) return { source: "community", origin: ORIGIN_TEXT.community, license: "CC BY 4.0" };
  return { source: "verified", origin: "Ilm-Mate savollar banki · DTM namunasi asosida", license: "Ilm-Mate" };
}
