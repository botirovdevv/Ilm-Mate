"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/** Full-width hairline bar draining to the server deadline (never a local timer). */
export function TimeBar({
  deadline,
  totalMs,
  offset = 0,
  paused,
}: {
  deadline: number;
  totalMs: number;
  offset?: number;
  paused?: boolean;
}) {
  const [now, setNow] = useState(() => Date.now() + offset);
  useEffect(() => {
    if (paused) return;
    let raf = 0;
    const tick = () => {
      setNow(Date.now() + offset);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [offset, paused]);

  const left = Math.max(0, deadline - now);
  const frac = totalMs ? left / totalMs : 0;
  const secs = Math.ceil(left / 1000);
  const urgent = secs <= 10 && !paused;

  return (
    <div className="flex items-center gap-3" role="timer" aria-label={`${secs}`}>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-subtle">
        <div
          className={cn("h-full rounded-full", urgent ? "bg-bad" : "bg-fg")}
          style={{ width: `${frac * 100}%` }}
        />
      </div>
      <span
        className={cn(
          "tabular w-9 text-right text-[15px] font-semibold",
          urgent ? "text-bad" : "text-fg",
        )}
      >
        {secs}s
      </span>
    </div>
  );
}
