"use client";

/**
 * Privacy + profile settings in both modes. Real: GET/PATCH /api/me/privacy and PATCH /api/me (stored on the server
 * and enforced there: friend requests, stranger messages, duel invites, profile and rating visibility). Minors (and
 * users without a birth year) can never open messages from strangers (PRD §5.4). Mock: the local demo store.
 */
import { useQuery } from "@tanstack/react-query";
import { USE_BACKEND, apiGet, apiRequest } from "@/lib/backend";
import { getQueryClient } from "@/lib/query-client";
import { setPrivacy as setPrivacyMock, usePrivacy as usePrivacyMock } from "./index";
import { ME_AGE, writePref } from "./social";
import type { ServerPrivacy } from "./server";

export type Privacy = ServerPrivacy;
type PrivacyResponse = ServerPrivacy & { minor: boolean };

const KEY = ["me", "privacy"] as const;

export function usePrivacySettings(): { privacy: Privacy; minor: boolean; loading: boolean } {
  const mock = usePrivacyMock();
  const { data, isLoading } = useQuery({ queryKey: KEY, queryFn: () => apiGet<PrivacyResponse>("/me/privacy"), enabled: USE_BACKEND });
  if (!USE_BACKEND) {
    return {
      privacy: {
        profile: (mock.profile === "public" ? "public" : mock.profile) as Privacy["profile"],
        challenge: mock.challenge as Privacy["challenge"],
        friendReq: mock.friendReq as Privacy["friendReq"],
        showRating: !!mock.showRating,
        league: !!mock.league,
        dmStrangers: !!mock.dmStrangers,
      },
      minor: ME_AGE < 18,
      loading: false,
    };
  }
  const fallback: Privacy = { profile: "public", challenge: "everyone", friendReq: "everyone", showRating: true, league: true, dmStrangers: false };
  return { privacy: data ?? fallback, minor: data?.minor ?? true, loading: isLoading };
}

export async function updatePrivacy(patch: Partial<Privacy>) {
  if (!USE_BACKEND) {
    for (const [k, v] of Object.entries(patch)) setPrivacyMock(k, v as string | boolean);
    return;
  }
  const next = await apiRequest<PrivacyResponse>("PATCH", "/me/privacy", patch);
  getQueryClient().setQueryData(KEY, next);
}

export interface ProfilePatch {
  name?: string;
  username?: string;
  region?: string | null;
  school?: string | null;
  birthYear?: number | null;
}

export async function saveProfile(p: ProfilePatch) {
  if (!USE_BACKEND) {
    writePref("profile", p);
    return;
  }
  await apiRequest("PATCH", "/me", p);
  await getQueryClient().invalidateQueries({ queryKey: ["me"] });
}

/** Uzbek text for profile / privacy errors. */
export function profileErrorText(code?: string) {
  switch (code) {
    case "username_taken":
      return "Bu login band";
    case "birth_year_locked":
      return "Tug‘ilgan yilni faqat bir marta kiritish mumkin. Xato bo‘lsa, qo‘llab-quvvatlash xizmatiga yozing.";
    case "minor_locked":
      return "18 yoshgacha bo‘lganlar uchun notanishlardan xabarlar yopiq";
    case "too_many_requests":
      return "Juda tez-tez. Birozdan keyin urinib ko‘ring";
    default:
      return "Saqlab bo‘lmadi. Qayta urinib ko‘ring";
  }
}
