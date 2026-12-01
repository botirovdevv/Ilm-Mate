"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { ChatChallenge, CommunityBattle, CommunityPostKind, CommunityReactionCode } from "@/lib/types/events";
import {
  SEED_ASSIGNMENTS, SEED_COMMUNITIES, SEED_CLASSES, SEED_DAILY, SEED_FRIENDSHIPS, SEED_MISTAKES, SEED_NOTEBOOKS,
  SEED_NOTIFICATIONS, SEED_PENDING, SEED_REPORTS, SEED_ROOMS, SEED_THREADS,
  type Assignment, type DailyDuel, type Friendship, type Mistake, type Notebook, type Notification,
  type Community, type MockAttempt, type PendingQuestion, type Report, type Room, type SchoolClass, type Thread,
} from "./world";

/** Mock community feed post (reactions = user ids per code). */
export interface MockCommunityPost {
  id: string;
  slug: string;
  authorId: string;
  kind: CommunityPostKind;
  text: string;
  challenge?: ChatChallenge;
  at: number;
  reactions: Partial<Record<CommunityReactionCode, string[]>>;
  comments: { id: string; authorId: string; text: string; at: number }[];
}
/** Mock moderation state per community slug (admins promoted by me, banned users). */
export interface MockCommunityMod {
  admins: string[];
  banned: string[];
}

const seedCommunityPosts = (): MockCommunityPost[] =>
  SEED_COMMUNITIES.flatMap((c) =>
    c.announcements.map((a) => ({ id: `p-${a.id}`, slug: c.slug, authorId: c.ownerId, kind: "announcement" as const, text: a.text, at: a.at, reactions: { like: c.memberIds.slice(1, 6) }, comments: [] })),
  );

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
  communities: Community[];
  communityRequests: string[];
  communityPosts: MockCommunityPost[];
  communityMod: Record<string, MockCommunityMod>;
  communityBattles: CommunityBattle[];
  tournamentRegs: string[];
  comments: ReviewComment[];
  reports: Report[];
  pending: PendingQuestion[];
  classes: SchoolClass[];
  assignments: Assignment[];
  /** My finished attempts per assignment id (student side). */
  myAttempts: Record<string, MockAttempt[]>;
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
  communities: SEED_COMMUNITIES,
  communityRequests: [] as string[],
  communityPosts: seedCommunityPosts(),
  communityMod: {} as Record<string, MockCommunityMod>,
  communityBattles: [] as CommunityBattle[],
  tournamentRegs: [] as string[],
  comments: [] as ReviewComment[],
  reports: SEED_REPORTS,
  pending: SEED_PENDING,
  classes: SEED_CLASSES,
  assignments: SEED_ASSIGNMENTS,
  myAttempts: {} as Record<string, MockAttempt[]>,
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
