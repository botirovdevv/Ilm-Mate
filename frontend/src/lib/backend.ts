"use client";

/**
 * Real backend access (used when NEXT_PUBLIC_USE_MOCK=0). See backend/CLAUDE.md for endpoints.
 * Login: Telegram / Google / phone OTP / email + password via the /login page (see `loginWith`), or the demo `dev-login`
 * in development. Every method returns the same JWT, cached in localStorage.
 */
import { useSession } from "@/lib/stores/session-store";
import type { ChallengeInfo } from "@/lib/types/events";
import type { DuelMode } from "@/lib/types/domain";

export const USE_BACKEND = process.env.NEXT_PUBLIC_USE_MOCK === "0" && !!process.env.NEXT_PUBLIC_API_URL;
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "";
/** Silent dev-login for the session user when no token is cached. Never in production builds (unless forced). */
export const DEV_LOGIN = process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_ALLOW_DEV_LOGIN === "1";
const TOKEN_KEY = "ilm-mate:token";

export interface AuthUser {
  id: string;
  username: string;
  name: string;
  avatarColor: string;
  region?: string | null;
  needsUsername?: boolean;
}
export interface AuthSession {
  token: string;
  user: AuthUser;
  isNew: boolean;
  needsUsername: boolean;
}
export interface Providers {
  telegram: boolean;
  /** Public numeric id of the login bot (null when Telegram login is off). */
  telegramBotId?: string | null;
  google: boolean;
  phone: boolean;
  /** Email + password (backend has a mailer: Resend in production, console in development). */
  email?: boolean;
  dev: boolean;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public body: { error?: string; retryAfter?: number; attemptsLeft?: number } & Record<string, unknown>,
  ) {
    super(body.error ?? `http_${status}`);
  }
}

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

/** Stores the JWT and copies the account into the session store. */
export function setSession(s: Pick<AuthSession, "token" | "user">) {
  try {
    localStorage.setItem(TOKEN_KEY, s.token);
  } catch {}
  const { id, username, name, avatarColor, region } = s.user;
  useSession.setState((st) => ({ user: { ...st.user, id, username, name, avatarColor, region: region ?? st.user.region } }));
}

export function logout() {
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch {}
}

async function request<T>(method: string, path: string, body?: unknown, token?: string | null): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new ApiError(res.status, json);
  return json as T;
}

export const getProviders = () => request<Providers>("GET", "/auth/providers");

/**
 * Signs in with the chosen identity and stores the session, replacing any session left in this browser. The old token is
 * deliberately not sent: with it the backend would link the identity to that account (409 if it belongs to another user,
 * or on a shared computer attach one person's Google/Telegram to someone else's account).
 */
export async function loginWith(
  method: "telegram" | "google" | "phone/verify" | "dev-login",
  body: unknown,
): Promise<AuthSession> {
  const s = await request<AuthSession>("POST", `/auth/${method}`, body);
  setSession(s);
  return s;
}

export const requestPhoneCode = (phone: string) =>
  request<{ ok: true; phone: string; expiresIn: number; devCode?: string }>("POST", "/auth/phone/request", { phone });

export async function chooseUsername(username: string, name?: string): Promise<AuthSession> {
  const s = await request<AuthSession>("POST", "/auth/username", { username, name }, getToken());
  setSession(s);
  return s;
}

const PUBLIC_PAGES = new Set(["login", "register", "verify-email", "forgot-password", "reset-password"]);

// ---------- Email + password (backend/src/login/email-auth.ts) ----------
type Locale = "uz" | "ru" | "en";
function currentLocale(): Locale {
  if (typeof window === "undefined") return "uz";
  const first = window.location.pathname.split("/").filter(Boolean)[0];
  return first === "ru" || first === "en" ? first : "uz";
}

/**
 * Sign-up: sends a verification link (no session yet). `link: true` (settings, logged in) adds email + password to
 * the current account instead. The response is the same whether or not the address already has an account.
 */
export const emailRegister = (body: { email: string; password: string; name?: string }, opts: { link?: boolean } = {}) =>
  request<{ ok: true; email: string; expiresIn: number }>("POST", "/auth/email/register", { ...body, locale: currentLocale() }, opts.link ? getToken() : null);

/** Opens the emailed link → session (new account: `needsUsername`). `linked` = email added to an existing account. */
export async function emailVerify(token: string): Promise<AuthSession & { linked: boolean }> {
  const s = await request<AuthSession & { linked: boolean }>("POST", "/auth/email/verify", { token });
  setSession(s);
  return s;
}

export const emailResend = (email: string) => request<{ ok: true }>("POST", "/auth/email/resend", { email, locale: currentLocale() });

export async function emailLogin(email: string, password: string): Promise<AuthSession> {
  const s = await request<AuthSession>("POST", "/auth/email/login", { email, password });
  setSession(s);
  return s;
}

export const emailForgot = (email: string) => request<{ ok: true }>("POST", "/auth/email/forgot", { email, locale: currentLocale() });

export async function emailReset(token: string, password: string): Promise<AuthSession> {
  const s = await request<AuthSession>("POST", "/auth/email/reset", { token, password });
  setSession(s);
  return s;
}

export const changePassword = (currentPassword: string, newPassword: string) =>
  request<{ ok: true }>("POST", "/auth/email/password", { currentPassword, newPassword }, getToken());

function goToLogin(query = "") {
  if (typeof window === "undefined") return;
  const parts = window.location.pathname.split("/").filter(Boolean);
  // `localePrefix: "as-needed"`: the default locale has no prefix (/register, not /uz/register).
  const locale = ["uz", "ru", "en"].includes(parts[0]) ? parts.shift()! : "uz";
  // Public pages (landing, sign-in, sign-up) stay put when logged out.
  if (parts.length === 0 || PUBLIC_PAGES.has(parts[0])) return;
  window.location.assign(`/${locale}/login${query}`);
}

/** Returns the cached JWT; in development logs in the session user via dev-login; otherwise sends to /login. */
export async function ensureLogin(): Promise<string> {
  const cached = getToken();
  if (cached) return cached;
  if (!DEV_LOGIN) {
    goToLogin();
    throw new Error("login_required");
  }
  // Screens fire several queries at once on first load; share one dev-login request between them.
  pendingLogin ??= devLogin().finally(() => (pendingLogin = null));
  return pendingLogin;
}

let pendingLogin: Promise<string> | null = null;
async function devLogin(): Promise<string> {
  const { username, name } = useSession.getState().user;
  return (await loginWith("dev-login", { username, name })).token;
}

function onUnauthorized(status: number, body?: ApiError["body"]) {
  if (status === 401) logout();
  // A moderator banned this account: drop the session; the login page explains (and refuses new logins).
  if (status === 403 && body?.error === "banned") {
    logout();
    goToLogin("?banned=1");
  }
}

export async function apiGet<T>(path: string): Promise<T> {
  const token = await ensureLogin();
  try {
    return await request<T>("GET", path, undefined, token);
  } catch (e) {
    if (e instanceof ApiError) onUnauthorized(e.status, e.body);
    throw e;
  }
}

export async function apiPost<T>(path: string, body: unknown): Promise<T> {
  const token = await ensureLogin();
  try {
    return await request<T>("POST", path, body, token);
  } catch (e) {
    if (e instanceof ApiError) onUnauthorized(e.status, e.body);
    throw e;
  }
}

/** multipart/form-data POST (file uploads) with the cached JWT. */
export async function apiUpload<T>(path: string, form: FormData): Promise<T> {
  const token = await ensureLogin();
  const res = await fetch(`${API_URL}${path}`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: form });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    onUnauthorized(res.status, json);
    throw new ApiError(res.status, json);
  }
  return json as T;
}

/** Any method (e.g. DELETE) with the cached JWT. */
export async function apiRequest<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = await ensureLogin();
  try {
    return await request<T>(method, path, body, token);
  } catch (e) {
    if (e instanceof ApiError) onUnauthorized(e.status, e.body);
    throw e;
  }
}

// ---------- Friend challenge via link /d/:code ----------
export function createChallenge(subjectId: string, mode: DuelMode, rated: boolean) {
  return apiPost<ChallengeInfo>("/challenges", { subjectId, mode, rated });
}

/** null when the code does not exist. */
export async function fetchChallenge(code: string): Promise<ChallengeInfo | null> {
  try {
    return await apiGet<ChallengeInfo>(`/challenges/${encodeURIComponent(code)}`);
  } catch (e) {
    if (e instanceof Error && e.message.endsWith(": 404")) return null;
    throw e;
  }
}
