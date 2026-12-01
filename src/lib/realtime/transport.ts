import type {
  ClientToServerEvents,
  ServerToClientEvents,
} from "@/lib/types/events";

type Handler<K extends keyof ServerToClientEvents> = ServerToClientEvents[K];

/** The one interface the UI talks to. Implemented by socket.io and by the mock bot. */
export interface DuelTransport {
  on<K extends keyof ServerToClientEvents>(event: K, handler: Handler<K>): () => void;
  emit<K extends keyof ClientToServerEvents>(
    event: K,
    ...args: Parameters<ClientToServerEvents[K]>
  ): void;
  disconnect(): void;
}

export class Emitter {
  private handlers = new Map<string, Set<(...a: unknown[]) => void>>();
  on(event: string, fn: (...a: never[]) => void) {
    const set = this.handlers.get(event) ?? new Set();
    set.add(fn as (...a: unknown[]) => void);
    this.handlers.set(event, set);
    return () => set.delete(fn as (...a: unknown[]) => void);
  }
  fire(event: string, payload?: unknown) {
    this.handlers.get(event)?.forEach((fn) => fn(payload));
  }
  clear() {
    this.handlers.clear();
  }
}
