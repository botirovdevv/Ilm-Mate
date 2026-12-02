"use client";

/** Live Quiz (Kahoot-style) — REST /api/live + Socket.IO `lq.*` (backend src/livequiz/). Needs the real backend. */
import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { ApiError, USE_BACKEND, apiGet, apiPost, ensureLogin } from "@/lib/backend";
import type { ClientToServerEvents, LiveQuizCreatePayload, LiveQuizHostAction, LiveQuizState, ServerToClientEvents } from "@/lib/types/events";

export const LIVE_AVAILABLE = USE_BACKEND && !!process.env.NEXT_PUBLIC_SOCKET_URL;

export const createLiveQuiz = (p: LiveQuizCreatePayload) => apiPost<LiveQuizState>("/live", p);
export const joinLiveQuiz = (pin: string, nickname: string) => apiPost<LiveQuizState>(`/live/${pin}/join`, { nickname });
export const leaveLiveQuiz = (pin: string) => apiPost<{ ok: true }>(`/live/${pin}/leave`, {});
export const myLiveQuizzes = () => apiGet<LiveQuizState[]>("/live/mine");

/** Uzbek text for API errors of this module. */
export function liveError(e: unknown) {
  const code = e instanceof ApiError ? e.body.error : undefined;
  switch (code) {
    case "not_found":
      return "Bunday PIN topilmadi yoki o‘yin tugagan";
    case "already_started":
      return "O‘yin allaqachon boshlangan";
    case "full":
      return "O‘yinda joy qolmagan";
    case "kicked":
      return "Siz bu o‘yindan chiqarilgansiz";
    case "host_cannot_play":
      return "Siz bu o‘yinning boshlovchisisiz";
    case "bad_nickname":
      return "Taxallus 2–20 belgi: harf, raqam, probel";
    case "nickname_blocked":
      return "Bu taxallusni ishlatib bo‘lmaydi";
    case "not_enough_questions":
      return "Bu mavzuda savollar yetarli emas";
    case "too_many_requests":
      return "Juda ko‘p urinish. Birozdan keyin qayta urinib ko‘ring";
    default:
      return "Xatolik yuz berdi. Qayta urinib ko‘ring";
  }
}

type S = Socket<ServerToClientEvents, ClientToServerEvents>;

/**
 * One session screen: initial state over REST, then live `lq.state` pushes. `offset` = server clock − local clock
 * (timer). `kicked` when the host removed me. `missing` when the PIN is unknown / I'm not in it.
 */
export function useLiveQuiz(pin: string) {
  const [state, setState] = useState<LiveQuizState | null>(null);
  const [offset, setOffset] = useState(0);
  const [kicked, setKicked] = useState(false);
  const [missing, setMissing] = useState(false);
  const sock = useRef<S | null>(null);

  const apply = useCallback((s: LiveQuizState) => {
    setOffset(s.serverNow - Date.now());
    setState(s);
  }, []);

  useEffect(() => {
    if (!LIVE_AVAILABLE || !pin) return;
    let closed = false;
    apiGet<LiveQuizState>(`/live/${pin}`)
      .then((s) => !closed && (s.isHost || s.me ? apply(s) : setMissing(true)))
      .catch(() => !closed && setMissing(true));
    void ensureLogin()
      .then((token) => {
        if (closed) return;
        const s: S = io(process.env.NEXT_PUBLIC_SOCKET_URL!, { transports: ["websocket"], auth: { token } });
        sock.current = s;
        s.on("connect", () => s.emit("lq.watch", { pin }));
        s.on("lq.state", (st) => st.pin === pin && apply(st));
        s.on("lq.kicked", (p) => p.pin === pin && setKicked(true));
      })
      .catch(() => {});
    return () => {
      closed = true;
      sock.current?.disconnect();
      sock.current = null;
    };
  }, [pin, apply]);

  const answer = useCallback((index: number, optionId: string) => sock.current?.emit("lq.answer", { pin, index, optionId }), [pin]);
  const host = useCallback((action: LiveQuizHostAction, playerId?: string) => sock.current?.emit("lq.host", { pin, action, playerId }), [pin]);
  return { state, offset, kicked, missing, answer, host };
}
