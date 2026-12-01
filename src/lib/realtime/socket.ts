import { io, type Socket } from "socket.io-client";
import type { ClientToServerEvents, ServerToClientEvents } from "@/lib/types/events";
import type { DuelTransport } from "./transport";

/** Real backend transport (Socket.IO). Same interface as the mock. */
export class SocketDuelTransport implements DuelTransport {
  private socket: Socket<ServerToClientEvents, ClientToServerEvents>;

  constructor(url: string, token?: string) {
    this.socket = io(url, { transports: ["websocket"], auth: token ? { token } : undefined });
  }

  on<K extends keyof ServerToClientEvents>(event: K, handler: ServerToClientEvents[K]) {
    // socket.io's generics are stricter than our map; the payload shapes are identical.
    this.socket.on(event, handler as never);
    return () => {
      this.socket.off(event, handler as never);
    };
  }

  emit<K extends keyof ClientToServerEvents>(
    event: K,
    ...args: Parameters<ClientToServerEvents[K]>
  ) {
    (this.socket.emit as (e: string, ...a: unknown[]) => void)(event, ...args);
  }

  disconnect() {
    this.socket.disconnect();
  }
}
