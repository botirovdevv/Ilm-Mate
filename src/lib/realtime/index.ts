import type { PlayerSummary } from "@/lib/types/domain";
import { MockDuelTransport } from "./mock";
import { SocketDuelTransport } from "./socket";
import type { DuelTransport } from "./transport";

export const USE_MOCK = process.env.NEXT_PUBLIC_USE_MOCK !== "0";

export function createDuelTransport(me: PlayerSummary, token?: string): DuelTransport {
  const url = process.env.NEXT_PUBLIC_SOCKET_URL;
  if (USE_MOCK || !url) return new MockDuelTransport(me);
  return new SocketDuelTransport(url, token);
}

export type { DuelTransport };
