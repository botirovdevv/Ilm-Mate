import { QueryClient } from "@tanstack/react-query";

/**
 * One QueryClient per browser tab, reachable outside React too: the social layer (`lib/api/social-server.ts`)
 * updates caches from plain functions (sendMessage, …) and from Socket.IO events. On the server a fresh client
 * is made per call so requests never share data.
 */
let browserClient: QueryClient | undefined;

const make = () => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 1 } } });

export function getQueryClient() {
  if (typeof window === "undefined") return make();
  return (browserClient ??= make());
}
