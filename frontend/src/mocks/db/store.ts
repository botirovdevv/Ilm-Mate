"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  SEED_ASSIGNMENTS, SEED_CLASSES, SEED_DAILY, SEED_FRIENDSHIPS, SEED_MISTAKES, SEED_NOTEBOOKS,
  SEED_NOTIFICATIONS, SEED_PENDING, SEED_REPORTS, SEED_ROOMS, SEED_THREADS,
  type Assignment, type DailyDuel, type Friendship, type Mistake, type Notebook, type Notification,
  type PendingQuestion, type Report, type Room, type SchoolClass, type Thread,
} from "./world";

export interface ReviewComment { id: string; duelId: string; questionId: string; userId: string; text: string; at: number }

export interface DbState {
  friendships: Friendship[];
  threads: Thread[];
  notebooks: Notebook[];
  rooms: Room[];
  mistakes: Mistake[];
  notifications: Notification[];
  daily: DailyDuel[];
  joinedCommunities: string[];
  tournamentRegs: string[];
  comments: ReviewComment[];
  reports: Report[];
  pending: PendingQuestion[];
  classes: SchoolClass[];
  assignments: Assignment[];
  privacy: Record<string, string | boolean>;
  set: (fn: (s: DbState) => Partial<DbState>) => void;
  reset: () => void;
}

const seed = () => ({
  friendships: SEED_FRIENDSHIPS,
  threads: SEED_THREADS,
  notebooks: SEED_NOTEBOOKS,
  rooms: SEED_ROOMS,
  mistakes: SEED_MISTAKES,
  notifications: SEED_NOTIFICATIONS,
  daily: SEED_DAILY,
  joinedCommunities: ["dtm-matematika", "11b-sinf"],
  tournamentRegs: [] as string[],
  comments: [] as ReviewComment[],
  reports: SEED_REPORTS,
  pending: SEED_PENDING,
  classes: SEED_CLASSES,
  assignments: SEED_ASSIGNMENTS,
  privacy: { profile: "public", challenge: "everyone", friendReq: "everyone", showRating: true, league: true, dmStrangers: false },
});

/** Mock backend state. Persisted locally; replaced by the real API when NEXT_PUBLIC_USE_MOCK=0. */
export const useDb = create<DbState>()(
  persist(
    (set) => ({
      ...seed(),
      set: (fn) => set((s) => fn(s)),
      reset: () => set(seed()),
    }),
    { name: "ilm-mate:db", version: 1, skipHydration: true },
  ),
);
