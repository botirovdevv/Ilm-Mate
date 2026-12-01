"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { PlayerSummary } from "@/lib/types/domain";

interface SessionState {
  user: PlayerSummary;
  xp: number;
  streak: number;
  applyDuelResult: (ratingAfter: number, xp: number) => void;
  setName: (name: string) => void;
}

/** Mock session until Supabase auth is wired. */
export const useSession = create<SessionState>()(
  persist(
    (set) => ({
      user: {
        id: "me",
        username: "aziz_dtm",
        name: "Aziz",
        avatarColor: "#1fa4f2",
        rating: 1386,
        rd: 95,
        region: "Toshkent",
      },
      xp: 140,
      streak: 6,
      applyDuelResult: (ratingAfter, xp) =>
        set((s) => ({ user: { ...s.user, rating: ratingAfter }, xp: s.xp + xp })),
      setName: (name) => set((s) => ({ user: { ...s.user, name } })),
    }),
    { name: "ilm-mate:session", skipHydration: true },
  ),
);
