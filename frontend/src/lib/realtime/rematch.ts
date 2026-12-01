"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "@/i18n/navigation";
import { ensureLogin, USE_BACKEND } from "@/lib/backend";
import { useSession } from "@/lib/stores/session-store";
import type { PlayerSummary } from "@/lib/types/domain";
import type { RematchDeclinedPayload } from "@/lib/types/events";
import { createDuelTransport, type DuelTransport } from "./index";

export type RematchState = "idle" | "requested" | "offered" | RematchDeclinedPayload["reason"];

/**
 * Rematch over Socket.IO on the Result screen (real backend only).
 * request → the opponent sees an offer → accept starts a new duel (`match.found`), and we jump to the live
 * page, whose `queue.join` re-syncs the running duel. Vs a bot the server accepts at once.
 * In mock mode `enabled` is false and the Result page links straight to a new bot duel instead.
 */
export function useRematch(duelId: string | undefined) {
  const router = useRouter();
  const [state, setState] = useState<RematchState>("idle");
  const [offerFrom, setOfferFrom] = useState<PlayerSummary | null>(null);
  const transport = useRef<DuelTransport | null>(null);

  useEffect(() => {
    if (!USE_BACKEND || !duelId) return;
    let cancelled = false;
    let cleanup = () => {};
    void (async () => {
      const token = await ensureLogin().catch(() => undefined);
      if (cancelled || !token) return;
      const t = createDuelTransport(useSession.getState().user, token);
      transport.current = t;
      const offs = [
        t.on("rematch.offered", (p) => {
          if (p.duelId !== duelId) return;
          setOfferFrom(p.from);
          setState("offered");
        }),
        t.on("rematch.declined", (p) => {
          if (p.duelId !== duelId) return;
          setOfferFrom(null);
          setState(p.reason);
        }),
        t.on("match.found", (p) => {
          const q = `subject=${p.subjectId}&mode=${p.mode}&rated=${p.rated ? 1 : 0}${p.opponent.isBot ? "&bot=1" : ""}`;
          router.replace(`/duel/live?${q}`);
        }),
      ];
      cleanup = () => {
        offs.forEach((off) => off());
        t.disconnect();
        transport.current = null;
      };
    })();
    return () => {
      cancelled = true;
      cleanup();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duelId]);

  const send = (event: "rematch.request" | "rematch.accept" | "rematch.decline") => {
    if (!duelId || !transport.current) return false;
    transport.current.emit(event, { duelId });
    return true;
  };

  return {
    enabled: USE_BACKEND,
    state,
    offerFrom,
    request: () => send("rematch.request") && setState("requested"),
    accept: () => send("rematch.accept") && setState("requested"),
    decline: () => {
      if (send("rematch.decline")) {
        setOfferFrom(null);
        setState("idle");
      }
    },
  };
}
