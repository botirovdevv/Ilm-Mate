"use client";

/**
 * Real backend access (used when NEXT_PUBLIC_USE_MOCK=0). See backend/CLAUDE.md for endpoints.
 * Auth is the demo `dev-login` for now; swap for Telegram/phone/Google later — callers only need a token.
 */
import { useSession } from "@/lib/stores/session-store";

export const USE_BACKEND = process.env.NEXT_PUBLIC_USE_MOCK === "0" && !!process.env.NEXT_PUBLIC_API_URL;
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "";
const TOKEN_KEY = "ilm-mate:token";

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

/** Logs in the current session user via dev-login (creating the account if needed) and caches the JWT. */
let pendingLogin: Promise<string> | null = null;
export function ensureLogin(): Promise<string> {
  const cached = getToken();
  if (cached) return Promise.resolve(cached);
  // Screens fire several queries at once on first load; share one dev-login request between them.
  pendingLogin ??= devLogin().finally(() => (pendingLogin = null));
  return pendingLogin;
}

async function devLogin(): Promise<string> {
  const { username, name } = useSession.getState().user;
  const res = await fetch(`${API_URL}/auth/dev-login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username, name }),
  });
  if (!res.ok) throw new Error(`login failed: ${res.status}`);
  const { token, user } = (await res.json()) as { token: string; user: { id: string } };
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {}
  useSession.setState((s) => ({ user: { ...s.user, id: user.id } }));
  return token;
}

export async function apiGet<T>(path: string): Promise<T> {
  const token = await ensureLogin();
  const res = await fetch(`${API_URL}${path}`, { headers: { authorization: `Bearer ${token}` } });
  if (res.status === 401) {
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch {}
  }
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return (await res.json()) as T;
}

export async function apiPost<T>(path: string, body: unknown): Promise<T> {
  const token = await ensureLogin();
  const res = await fetch(`${API_URL}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return (await res.json()) as T;
}
