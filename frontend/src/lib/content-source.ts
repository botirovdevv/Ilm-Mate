/**
 * Question provenance (content strategy: verified / AI-generated / community).
 * Frontend-side until the backend stores source + licence per question (see backend/HANDOFF.md).
 */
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
}

/** Bank questions are teacher/moderator-verified; notebook ("ai-", "nb-") and community ("c-") ids are marked as such. */
export function questionProvenance(id: string): Provenance {
  if (/^(ai|nb)[-_]/.test(id)) return { source: "ai", origin: "Foydalanuvchi manbasidan (Notebook)", license: "Shaxsiy foydalanish" };
  if (/^c[-_]/.test(id)) return { source: "community", origin: "Hamjamiyat · moderator tekshirgan", license: "CC BY 4.0" };
  return { source: "verified", origin: "Ilm-Mate savollar banki · DTM namunasi asosida", license: "Ilm-Mate" };
}
