"use client";

/** Social-only data helpers (friends, messages, notifications, settings). */
import { useEffect, useState } from "react";
import { useDb } from "@/mocks/db/store";
import { NOW, type Friendship } from "@/mocks/db/world";
import { USE_BACKEND } from "@/lib/backend";
import { markNotificationReadServer, restoreFriendshipServer, unblockUserServer } from "./social-server";

const db = () => useDb.getState();

/** Demo user's age — 11th grader, so stranger DMs are locked (PRD §2.4). */
export const ME_AGE = 17;

/** "Now" that is stable on the server (fixed seed time) and live on the client. */
export function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(NOW);
  useEffect(() => {
    const tick = () => setNow(Math.max(Date.now(), NOW));
    tick();
    const id = setInterval(tick, intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

/** True after the first client render — gates timezone-dependent output. */
export function useMounted() {
  const [m, setM] = useState(false);
  useEffect(() => setM(true), []);
  return m;
}

export const restoreFriendship = USE_BACKEND ? restoreFriendshipServer : restoreFriendshipMock;
function restoreFriendshipMock(f: Friendship) {
  db().set((s) => ({ friendships: [...s.friendships.filter((x) => x.userId !== f.userId), f] }));
}

export const markNotificationRead = USE_BACKEND ? markNotificationReadServer : markNotificationReadMock;
function markNotificationReadMock(id: string) {
  db().set((s) => ({ notifications: s.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)) }));
}

export const unblockUser = USE_BACKEND ? unblockUserServer : unblockUserMock;
function unblockUserMock(userId: string) {
  db().set((s) => ({ friendships: s.friendships.filter((f) => !(f.userId === userId && f.status === "blocked")) }));
}

/** Small persisted per-device JSON prefs under the "ilm-mate:" namespace. */
export function readPref<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(`ilm-mate:${key}`);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}
export function writePref(key: string, value: unknown) {
  try {
    localStorage.setItem(`ilm-mate:${key}`, JSON.stringify(value));
  } catch {}
}

export function clockTime(at: number) {
  return new Date(at).toLocaleTimeString("uz-UZ", { hour: "2-digit", minute: "2-digit", hour12: false });
}
