"use client";

import { QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useSession } from "@/lib/stores/session-store";
import { useDb } from "@/mocks/db/store";
import { USE_BACKEND } from "@/lib/backend";
import { meQuery } from "@/lib/api/server";
import { getQueryClient } from "@/lib/query-client";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import { SocialLive } from "@/components/shell/social-live";
import { ThemeSync } from "@/components/shell/theme-toggle";

export function AppProviders({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(getQueryClient);

  // Persisted session is restored after hydration so SSR and first client render match.
  // Real mode: then log in (dev-login) and load the server profile, which copies the server rating into the session (header).
  useEffect(() => {
    void Promise.resolve(useSession.persist.rehydrate()).then(() => {
      if (USE_BACKEND) void queryClient.prefetchQuery(meQuery);
    });
    void useDb.persist.rehydrate();
  }, [queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        {children}
        <Toaster position="top-right" closeButton />
        <SocialLive />
        <ThemeSync />
      </TooltipProvider>
    </QueryClientProvider>
  );
}
