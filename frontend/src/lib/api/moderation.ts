"use client";

/**
 * Moderation / admin access + profile badges, both modes. Real mode: platform role from `GET /me` (`users.role`),
 * the queue and admin panel via ./moderation-server.ts, badges from the profile's `badges`. Mock mode: everyone
 * sees the staff screens (they run on the mock DB) and the static badge catalogue.
 */
import { useQuery } from "@tanstack/react-query";
import { USE_BACKEND } from "@/lib/backend";
import { BADGES, type Badge } from "@/mocks/db/world";
import type { MockUser } from "@/mocks/db/users";
import type { PlatformRole } from "@/lib/types/events";
import { meQuery } from "./server";

export * as Mod from "./moderation-server";
export const MOD_BACKEND = USE_BACKEND;

export const isStaffRole = (r: PlatformRole | "bot" | undefined) => r === "moderator" || r === "admin";

/** My platform role (undefined while loading in real mode). Mock: "admin" so the demo shows every screen. */
export const usePlatformRole: () => PlatformRole | undefined = USE_BACKEND ? usePlatformRoleServer : () => "admin";
function usePlatformRoleServer(): PlatformRole | undefined {
  const role = useQuery(meQuery).data?.role;
  return role === "bot" ? "student" : role;
}

/** Whether a staff nav entry (`mod`, `admin`) is shown. Hidden while the role loads in real mode. */
export function useNavAllowed(): (key: string) => boolean {
  const role = usePlatformRole();
  return (key) => (key === "mod" ? isStaffRole(role) : key === "admin" ? role === "admin" : true);
}

export interface ProfileBadge extends Badge {
  /** Times earned (real mode, e.g. tournaments won). */
  count?: number;
}

/**
 * The profile's badge grid. Mock: the static catalogue. Real: the catalogue with only the badges the server says
 * the user earned (so far `champion` = "Turnir g‘olibi", awarded at a tournament's finish) lit up.
 */
export function profileBadges(user: MockUser): ProfileBadge[] {
  if (!USE_BACKEND) return BADGES;
  const earned = new Map((user.badges ?? []).map((b) => [b.code, b]));
  return BADGES.map((b) => {
    const e = earned.get(b.id);
    return e ? { ...b, earnedAt: e.lastAt, count: e.count } : { ...b, earnedAt: undefined };
  });
}
