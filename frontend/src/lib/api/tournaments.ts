"use client";

/**
 * Tournaments: list, detail, register / leave, create / cancel, live updates. Real mode → ./tournaments-server.ts
 * (REST + Socket.IO); mock mode → the seed catalogue in ./learn.ts with registrations in the mock DB
 * (`useTournamentRegs` / `toggleTournament` from `@/lib/api`). The choice is fixed at module load.
 * Both modes speak the contract's `TournamentInfo`; only real mode has a `TournamentDetail` (standings, games,
 * bracket) — mock screens keep their simulated tables.
 */
import { useMemo } from "react";
import { USE_BACKEND } from "@/lib/backend";
import { toggleTournament, useTournamentRegs } from "@/lib/api";
import { ALL_TOURNAMENTS, tournamentById } from "./learn";
import { ME_ID } from "@/mocks/db/users";
import type { Tournament } from "@/mocks/db/world";
import type { TournamentCreatePayload, TournamentDetail, TournamentInfo, TournamentPairedPayload } from "@/lib/types/events";
import * as S from "./tournaments-server";

export type { TournamentDetail, TournamentInfo, TournamentPairedPayload };
export const tournamentErrorText = S.tournamentErrorText;
/** Creating tournaments needs the backend (mock mode has a fixed catalogue). */
export const CAN_CREATE_TOURNAMENTS = USE_BACKEND;

function mockInfo(t: Tournament, regs: string[]): TournamentInfo {
  const registered = regs.includes(t.id) || t.playerIds.includes(ME_ID);
  return {
    id: t.id,
    name: t.name,
    description: "",
    format: t.format,
    subjectId: t.subjectId,
    mode: t.mode,
    rated: true,
    status: t.status,
    startsAt: t.startsAt,
    endsAt: t.startsAt + t.durationMin * 60_000,
    durationMin: t.durationMin,
    rounds: t.format === "swiss" ? 5 : t.format === "knockout" ? 4 : 0,
    currentRound: 0,
    minRating: null,
    maxRating: null,
    maxPlayers: t.format === "knockout" ? 16 : null,
    playerCount: t.playerIds.filter((p) => p !== ME_ID).length + (registered ? 1 : 0),
    organizer: t.organizer,
    community: null,
    prize: t.prize ?? null,
    prizeXp: t.format === "knockout" ? [300] : [300, 200, 100],
    registered,
    canManage: false,
    myRating: null,
    joinBlock: t.status === "upcoming" ? null : "closed",
  };
}

function useTournamentsMock(community?: { slug: string; name: string }): { list: TournamentInfo[]; loading: boolean } {
  const regs = useTournamentRegs();
  return useMemo(
    () => ({ list: ALL_TOURNAMENTS.filter((t) => !community || t.organizer === community.name).map((t) => mockInfo(t, regs)), loading: false }),
    [regs, community],
  );
}

function useTournamentMock(id: string): { info: TournamentInfo | null; detail: TournamentDetail | null; mock: Tournament | null; loading: boolean } {
  const regs = useTournamentRegs();
  return useMemo(() => {
    const t = tournamentById(id);
    return { info: t ? mockInfo(t, regs) : null, detail: null, mock: t ?? null, loading: false };
  }, [id, regs]);
}

function useTournamentServerView(id: string) {
  const { detail, loading } = S.useTournamentServer(id);
  return { info: detail as TournamentInfo | null, detail, mock: null as Tournament | null, loading };
}

/** All tournaments (upcoming, live, finished) — or one community's. */
export const useTournaments: (community?: { slug: string; name: string }) => { list: TournamentInfo[]; loading: boolean } = USE_BACKEND
  ? (c) => S.useTournamentsServer(c?.slug)
  : useTournamentsMock;

/** One tournament: `info` in both modes, `detail` (standings / games / bracket) in real mode, `mock` in mock mode. */
export const useTournament: (id: string) => { info: TournamentInfo | null; detail: TournamentDetail | null; mock: Tournament | null; loading: boolean } =
  USE_BACKEND ? useTournamentServerView : useTournamentMock;

/** Live updates + "your game is paired" while the tournament page is open (no-op in mock mode). */
export const useTournamentLive: (id: string, onPaired: (p: TournamentPairedPayload) => void) => void = USE_BACKEND
  ? S.useTournamentLiveServer
  : () => {};

/** Register (true) / leave or pause (false). */
export async function setTournamentRegistered(t: TournamentInfo, on: boolean): Promise<void> {
  if (USE_BACKEND) {
    await S.setRegisteredServer(t.id, on);
    return;
  }
  if (t.registered !== on) toggleTournament(t.id);
}

export const createTournament: (input: TournamentCreatePayload) => Promise<TournamentInfo> = (input) => S.createTournamentServer(input);
export const cancelTournament: (id: string) => Promise<void> = (id) => S.cancelTournamentServer(id);
