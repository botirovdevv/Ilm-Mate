"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useRouter } from "@/i18n/navigation";
import { getToken, USE_BACKEND } from "@/lib/backend";
import { useSocialLive } from "@/lib/api/social-server";

/**
 * Real mode: one Socket.IO connection per tab for live messages / notifications (renders nothing). Mounted in the
 * root providers so notifications pop up (top right) on every page — app screens, duel pages, /d/:code — but only
 * once the user has a session (never on the landing / login pages before signing in).
 */
export function SocialLive() {
  const router = useRouter();
  const pathname = usePathname();
  const [loggedIn, setLoggedIn] = useState(false);
  useEffect(() => setLoggedIn(!!getToken()), [pathname]);
  const open = useCallback((href: string) => router.push(href), [router]);
  useSocialLive(USE_BACKEND && loggedIn, open);
  return null;
}
