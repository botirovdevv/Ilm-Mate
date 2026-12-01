"use client";

import { useCallback } from "react";
import { useRouter } from "@/i18n/navigation";
import { USE_BACKEND } from "@/lib/backend";
import { useSocialLive } from "@/lib/api/social-server";

/** Real mode: one Socket.IO connection per tab for live messages / notifications (renders nothing). */
export function SocialLive() {
  const router = useRouter();
  const open = useCallback((href: string) => router.push(href), [router]);
  useSocialLive(USE_BACKEND, open);
  return null;
}
