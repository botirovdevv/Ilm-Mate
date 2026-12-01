"use client";

import { useEffect, useState } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

type Preset = "25" | "50";
const PRESETS: Record<Preset, { focus: number; rest: number }> = { "25": { focus: 25, rest: 5 }, "50": { focus: 50, rest: 10 } };

/** Shared room Pomodoro (mock: everyone sees the same local timer). Calls onFocusTick each second of focus. */
export function Pomodoro({ onFocusTick }: { onFocusTick?: () => void }) {
  const [preset, setPreset] = useState<Preset>("25");
  const [phase, setPhase] = useState<"focus" | "rest">("focus");
  // While running the timer counts to `endsAt`; while paused it keeps `pausedLeft` seconds.
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [pausedLeft, setPausedLeft] = useState(PRESETS["25"].focus * 60);
  const [now, setNow] = useState(0);
  const running = endsAt !== null;

  useEffect(() => {
    if (endsAt === null) return;
    const id = window.setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (phase === "focus") onFocusTick?.();
      if (t >= endsAt) {
        const next = phase === "focus" ? "rest" : "focus";
        setPhase(next);
        setEndsAt(t + PRESETS[preset][next] * 60_000);
        toast(next === "rest" ? "Tanaffus! Biroz dam oling" : "Fokus vaqti boshlandi");
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [endsAt, phase, preset, onFocusTick]);

  const left = running ? Math.max(0, Math.ceil((endsAt - (now || endsAt - pausedLeft * 1000)) / 1000)) : pausedLeft;

  const toggle = () => {
    const t = Date.now();
    if (running) {
      setPausedLeft(left);
      setEndsAt(null);
    } else {
      setNow(t);
      setEndsAt(t + pausedLeft * 1000);
    }
  };

  const switchPreset = (p: Preset) => {
    setPreset(p);
    setPhase("focus");
    setPausedLeft(PRESETS[p].focus * 60);
    setEndsAt(null);
  };

  const mm = String(Math.floor(left / 60)).padStart(2, "0");
  const ss = String(left % 60).padStart(2, "0");

  return (
    <div className="flex h-11 items-center gap-1 rounded-md bg-elev pl-2.5 pr-1">
      <span
        className={cn(
          "rounded px-1.5 py-0.5 text-[11.5px] font-semibold max-sm:hidden",
          phase === "focus" ? "bg-brand-tint text-brand-text" : "bg-info-tint text-info",
        )}
      >
        {phase === "focus" ? "Fokus" : "Tanaffus"}
      </span>
      <span className={cn("tabular w-[54px] text-center text-[17px] font-bold", phase === "focus" ? "text-fg" : "text-info")} role="timer" title={phase === "focus" ? "Fokus" : "Tanaffus"}>
        {mm}:{ss}
      </span>
      <button
        onClick={toggle}
        aria-label={running ? "Pauza" : "Boshlash"}
        className="grid size-9 place-items-center rounded-md bg-key text-fg hover:brightness-110"
      >
        {running ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
      </button>
      <button
        onClick={() => switchPreset(preset)}
        aria-label="Qayta boshlash"
        className="grid size-9 place-items-center rounded-md text-fg-muted hover:bg-subtle hover:text-fg max-sm:hidden"
      >
        <RotateCcw className="size-3.5" />
      </button>
      <button
        onClick={() => switchPreset(preset === "25" ? "50" : "25")}
        className="tabular h-9 rounded-md px-1.5 text-[12px] font-semibold text-fg-muted hover:bg-subtle hover:text-fg"
        title="Pomodoro rejimi"
      >
        {PRESETS[preset].focus}/{PRESETS[preset].rest}
      </button>
    </div>
  );
}
