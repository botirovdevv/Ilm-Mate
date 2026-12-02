"use client";

import { createContext, useContext } from "react";
import { create, useStore, type StateCreator, type StoreApi, type UseBoundStore } from "zustand";
import type { PlayerSummary, PublicQuestion } from "@/lib/types/domain";
import type {
  DuelEndPayload,
  MatchFoundPayload,
  OpponentAnsweredPayload,
  QuestionResultPayload,
  ReactionCode,
} from "@/lib/types/events";

export type DuelPhase = "idle" | "queue" | "found" | "countdown" | "question" | "reveal" | "ended";
export type Pip = "pending" | "correct" | "wrong";

export interface DuelState {
  phase: DuelPhase;
  match: MatchFoundPayload | null;
  countdown: number;
  index: number;
  question: PublicQuestion | null;
  deadline: number;
  clockOffset: number; // serverNow - Date.now()
  selected: string | null;
  submitted: boolean;
  confident: boolean;
  confidenceLeft: number;
  opponentAnswered: boolean;
  lastResult: QuestionResultPayload | null;
  score: { me: number; opponent: number };
  pips: { me: Pip[]; opponent: Pip[] };
  reaction: { from: "me" | "opponent"; code: ReactionCode; at: number } | null;
  end: DuelEndPayload | null;
  focusLost: number;

  reset: () => void;
  setQueue: () => void;
  onMatch: (m: MatchFoundPayload) => void;
  onCountdown: (s: number) => void;
  onQuestion: (index: number, q: PublicQuestion, deadline: number, serverNow: number) => void;
  select: (id: string) => void;
  toggleConfident: () => void;
  markSubmitted: () => void;
  onOpponentAnswered: (p: OpponentAnsweredPayload) => void;
  onResult: (r: QuestionResultPayload) => void;
  onReaction: (from: "me" | "opponent", code: ReactionCode) => void;
  onEnd: (e: DuelEndPayload) => void;
  addFocusLost: () => void;
}

const initial = {
  phase: "idle" as DuelPhase,
  match: null,
  countdown: 3,
  index: 0,
  question: null,
  deadline: 0,
  clockOffset: 0,
  selected: null,
  submitted: false,
  confident: false,
  confidenceLeft: 2,
  opponentAnswered: false,
  lastResult: null,
  score: { me: 0, opponent: 0 },
  pips: { me: [] as Pip[], opponent: [] as Pip[] },
  reaction: null,
  end: null,
  focusLost: 0,
};

const duelState: StateCreator<DuelState> = (set) => ({
  ...initial,
  reset: () => set({ ...initial }),
  setQueue: () => set({ ...initial, phase: "queue" }),
  onMatch: (m) =>
    set({
      phase: "found",
      match: m,
      pips: {
        me: Array(m.totalQuestions).fill("pending"),
        opponent: Array(m.totalQuestions).fill("pending"),
      },
    }),
  onCountdown: (s) => set({ phase: "countdown", countdown: s }),
  onQuestion: (index, q, deadline, serverNow) =>
    set({
      phase: "question",
      index,
      question: q,
      deadline,
      clockOffset: serverNow - Date.now(),
      selected: null,
      submitted: false,
      confident: false,
      opponentAnswered: false,
      lastResult: null,
    }),
  select: (id) => set((s) => (s.submitted ? s : { selected: id })),
  toggleConfident: () =>
    set((s) => (s.confidenceLeft > 0 && !s.submitted ? { confident: !s.confident } : s)),
  markSubmitted: () =>
    set((s) => ({
      submitted: true,
      confidenceLeft: s.confident ? s.confidenceLeft - 1 : s.confidenceLeft,
    })),
  onOpponentAnswered: (p) =>
    set((s) => {
      const patch: Partial<DuelState> = {};
      // The "answered" tick belongs to the question on my screen only.
      if (p.index === s.index) patch.opponentAnswered = true;
      if (p.isCorrect !== undefined) {
        const op = [...s.pips.opponent];
        op[p.index] = p.isCorrect ? "correct" : "wrong";
        patch.pips = { me: s.pips.me, opponent: op };
      }
      if (p.score !== undefined) patch.score = { me: s.score.me, opponent: p.score };
      return patch;
    }),
  onResult: (r) =>
    set((s) => {
      const me = [...s.pips.me];
      me[r.index] = r.me.isCorrect ? "correct" : "wrong";
      // Opponent not there yet: keep their pip as is (it fills in from `opponent.answered`).
      const op = [...s.pips.opponent];
      if (r.opponent) op[r.index] = r.opponent.isCorrect ? "correct" : "wrong";
      return {
        phase: "reveal",
        lastResult: r,
        score: { me: r.score.me, opponent: Math.max(r.score.opponent, s.score.opponent) },
        pips: { me, opponent: op },
      };
    }),
  onReaction: (from, code) => set({ reaction: { from, code, at: Date.now() } }),
  onEnd: (e) => set({ phase: "ended", end: e }),
  addFocusLost: () => set((s) => ({ focusLost: s.focusLost + 1 })),
});

export type DuelStore = UseBoundStore<StoreApi<DuelState>>;

/** A fresh, independent duel store (the landing page demo drives its own copy). */
export const createDuelStore = (): DuelStore => create<DuelState>()(duelState);

/** The live duel's store. */
export const useDuel = createDuelStore();

/** Lets duel views read a store other than the live one; defaults to the live store. */
export const DuelStoreContext = createContext<DuelStore>(useDuel);

export function useDuelStore(): DuelState;
export function useDuelStore<T>(selector: (s: DuelState) => T): T;
export function useDuelStore<T>(selector?: (s: DuelState) => T) {
  const store = useContext(DuelStoreContext);
  return useStore(store, selector ?? ((s: DuelState) => s as unknown as T));
}

export type { PlayerSummary };
