"use client";

import { useEffect, useRef, useState } from "react";
import { Hand, Mic, MicOff, PenLine, Timer, Video, VideoOff } from "lucide-react";
import { toast } from "sonner";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { PressKey } from "@/components/game/press-key";
import { ME_ID, type MockUser } from "@/lib/api";
import { hashStr } from "@/lib/api/rooms";
import { cn } from "@/lib/utils";
import { Whiteboard } from "./whiteboard";

export function VideoStage({
  members,
  hostMuted,
  handRaised,
  lesson,
  focusMinutes,
}: {
  members: MockUser[];
  hostMuted: Set<string>;
  handRaised: boolean;
  lesson: boolean;
  focusMinutes: number;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [camOn, setCamOn] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [board, setBoard] = useState(lesson);
  const [speaking, setSpeaking] = useState<string | null>(null);

  const stopCam = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCamOn(false);
  };

  const toggleCam = async () => {
    if (camOn) return stopCam();
    if (!navigator.mediaDevices?.getUserMedia) {
      toast.error("Brauzeringiz kamerani qo‘llab-quvvatlamaydi");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      streamRef.current = stream;
      setCamOn(true);
    } catch {
      toast.error("Kameraga ruxsat berilmadi");
    }
  };

  // Attach the stream once the <video> is rendered; stop all tracks when leaving.
  useEffect(() => {
    if (camOn && videoRef.current && streamRef.current) videoRef.current.srcObject = streamRef.current;
  }, [camOn]);
  useEffect(() => () => streamRef.current?.getTracks().forEach((t) => t.stop()), []);

  // Simulated "who is speaking" ring among unmuted others.
  useEffect(() => {
    const id = window.setInterval(() => {
      const pool = members.filter((m) => m.id !== ME_ID && !isMuted(m.id, hostMuted));
      setSpeaking(pool.length && Math.random() < 0.7 ? pool[Math.floor(Math.random() * pool.length)].id : null);
    }, 2200);
    return () => window.clearInterval(id);
  }, [members, hostMuted]);

  return (
    <div className="space-y-3">
      {board && <Whiteboard />}

      <div className={cn("grid gap-2", board ? "grid-cols-3 sm:grid-cols-4 lg:grid-cols-6" : "grid-cols-2 sm:grid-cols-3")}>
        {members.map((m) => {
          const me = m.id === ME_ID;
          const muted = me ? !micOn : isMuted(m.id, hostMuted);
          const talking = me ? micOn : speaking === m.id;
          return (
            <div
              key={m.id}
              className={cn(
                "relative grid aspect-video place-items-center overflow-hidden rounded-lg border bg-subtle transition-shadow",
                talking ? "border-ok shadow-[0_0_0_2px_var(--ok)]" : "border-line",
              )}
            >
              {me && camOn ? (
                <video ref={videoRef} autoPlay playsInline muted className="absolute inset-0 size-full -scale-x-100 object-cover" />
              ) : (
                <PlayerAvatar name={m.name} color={m.avatarColor} size={board ? 32 : 52} />
              )}
              <div className="absolute inset-x-1.5 bottom-1.5 flex items-center gap-1">
                <span className="flex min-w-0 items-center gap-1 rounded bg-black/55 px-1.5 py-0.5 text-[11.5px] font-medium text-white">
                  {muted ? <MicOff className="size-3 shrink-0" /> : <Mic className="size-3 shrink-0" />}
                  <span className="truncate">{me ? "Siz" : m.name.split(" ")[0]}</span>
                </span>
              </div>
              {me && handRaised && (
                <span className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded-full bg-opp text-white">
                  <Hand className="size-3.5" />
                </span>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex items-center gap-2">
        <PressKey tone={camOn ? "plain" : "subtle"} size="lg" onClick={toggleCam} aria-pressed={camOn} aria-label={camOn ? "Kamerani o‘chirish" : "Kamerani yoqish"} className="px-4">
          {camOn ? <Video /> : <VideoOff />}
        </PressKey>
        <PressKey tone={micOn ? "plain" : "subtle"} size="lg" onClick={() => setMicOn((v) => !v)} aria-pressed={micOn} aria-label={micOn ? "Mikrofonni o‘chirish" : "Mikrofonni yoqish"} className="px-4">
          {micOn ? <Mic /> : <MicOff />}
        </PressKey>
        <PressKey tone={board ? "primary" : "plain"} size="lg" onClick={() => setBoard((v) => !v)} aria-pressed={board}>
          <PenLine /> Doska
        </PressKey>
        <span className="ml-auto flex items-center gap-1.5 text-[14px] font-semibold text-fg-muted" title="Bugun room’da">
          <Timer className="size-4" /> <span className="tabular text-fg">{focusMinutes}</span> daq
        </span>
      </div>
    </div>
  );
}

/** Some simulated members keep their mic off; host can mute anyone. */
function isMuted(id: string, hostMuted: Set<string>) {
  return hostMuted.has(id) || hashStr(id) % 3 === 0;
}
