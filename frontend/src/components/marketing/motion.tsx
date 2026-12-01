"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useInView } from "motion/react";

/** Confident deceleration used across the landing page. */
export const EASE = [0.16, 1, 0.3, 1] as const;

const noopSubscribe = () => () => {};

/**
 * False during SSR and hydration, true afterwards. Branch on client-only values
 * (reduced motion, in-view) through this so server and first client render match.
 */
export function useHydrated() {
  return useSyncExternalStore(noopSubscribe, () => true, () => false);
}

/**
 * Scroll-reveal state that is visible by default: the server (and a page without JS)
 * renders "shown"; after hydration, offscreen content drops to "hidden" instantly and
 * plays back to "shown" when it scrolls in.
 */
export function revealState(hydrated: boolean, inView: boolean) {
  return !hydrated || inView ? "shown" : "hidden";
}

/**
 * Counts from `from` to `to` once `run` is true. `ms <= 0` jumps straight to the end.
 * Mount a fresh component per run (the hero does) so a replay never shows a stale value.
 */
export function useCountUp(from: number, to: number, run: boolean, ms = 900, ease: "out" | "linear" = "out") {
  const [value, setValue] = useState(from);
  useEffect(() => {
    if (!run || ms <= 0) return;
    let raf = 0;
    const start = performance.now();
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / ms);
      const e = ease === "linear" ? p : 1 - Math.pow(1 - p, 4);
      setValue(Math.round(from + (to - from) * e));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [from, to, run, ms, ease]);
  if (!run) return from;
  return ms <= 0 ? to : value;
}

export function CountUp({ from, to, ms = 900, ease }: { from: number; to: number; ms?: number; ease?: "out" | "linear" }) {
  return <>{useCountUp(from, to, true, ms, ease)}</>;
}

/**
 * Section reveal for CSS one-shot animations. Returns a ref and a value for `data-reveal`:
 * "shown" on the server / without JS (content visible, nothing waits on hydration),
 * "hidden" after hydration while offscreen, "shown" once the section scrolls in (then stays).
 */
export function useReveal<T extends Element>(amount = 0.3) {
  const ref = useRef<T>(null);
  const inView = useInView(ref, { once: true, amount });
  return [ref, revealState(useHydrated(), inView)] as const;
}
