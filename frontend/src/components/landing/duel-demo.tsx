"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useInView, useReducedMotion } from "motion/react";
import { Check, RotateCcw, Trophy, X } from "lucide-react";
import { MathText } from "@/components/game/math-text";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { cn } from "@/lib/utils";
import { CountUp, EASE, useHydrated } from "./motion";

const TICK_MS = 700;
const LOOP = 17;
const ROUNDS = 2; // then it rests on the result (WCAG 2.2.2)
// Timeline (ticks): 3 I pick B · 5 opponent picks C · 7 reveal · 9 duel ends, rating ticks · 16 fade before the next round.
const PICK = 3;
const OPP = 5;
const REVEAL = 7;
const END = 9;
const FADE = LOOP - 1;
const RESULT = LOOP - 2; // the resting result frame inside a round
// Round 0 is the result frame only: it is what the server renders and what reduced motion keeps.
// Once in view it fades (FADE) and real rounds 1..ROUNDS play, each remounted fresh.
const FIRST = RESULT;
const LAST = LOOP * ROUNDS + RESULT;

const OPTIONS = ["$-5$", "$5$", "$6$", "$-6$"];
const CORRECT = 1;
const OPP_PICK = 2;

const ME = { name: "Aziz", color: "#3f8a24", rating: 1386 };
const OPPONENT = { name: "Madina", color: "#9b6bf2", rating: 1402 };

/**
 * The product's mechanism, shown rather than described: the last question of a Blitz duel,
 * both answers, the reveal, and the rating ticking to its new value.
 */
export function DuelDemo() {
  const ref = useRef<HTMLElement>(null);
  const inView = useInView(ref, { amount: 0.4 });
  const hydrated = useHydrated();
  const prefersReduced = useReducedMotion();
  const reduce = hydrated && !!prefersReduced;
  const [step, setStep] = useState(FIRST);
  const [paused, setPaused] = useState(false);
  const [replays, setReplays] = useState(0);
  const [hiding, setHiding] = useState(false);
  const done = step >= LAST;

  // Replay goes through the same fade as a round change: hide, remount the round while hidden, show.
  const replay = () => {
    setHiding(true);
    setTimeout(() => {
      setReplays((n) => n + 1);
      setStep(LOOP * ROUNDS);
      setPaused(false);
      setHiding(false);
    }, 320);
  };

  useEffect(() => {
    if (!inView || reduce || paused || done) return;
    const id = setInterval(() => setStep((s) => Math.min(s + 1, LAST)), TICK_MS);
    return () => clearInterval(id);
  }, [inView, reduce, paused, done]);

  const live = hydrated && !reduce;
  const t = live ? step % LOOP : RESULT;
  const round = live ? Math.floor(step / LOOP) : 0;
  const animateIn = round > 0; // round 0 mounts already settled (matches SSR)
  const picked = t >= PICK;
  const oppPicked = t >= OPP;
  const revealed = t >= REVEAL;
  const ended = t >= END;
  const fading = t === FADE || hiding;
  const secs = 24 - Math.min(t, REVEAL);

  return (
    <figure
      ref={ref}
      aria-label="Duel namunasi: oxirgi savol, ikkala javob va reyting o‘zgarishi"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="overflow-hidden rounded-xl border border-line bg-elev shadow-[0_24px_64px_rgb(0_0_0/0.28)]"
    >
      <motion.div aria-hidden animate={{ opacity: fading ? 0 : 1 }} transition={{ duration: 0.25, ease: "easeOut" }}>
        <div key={`${round}-${replays}`}>
          {/* Players + score */}
          <div className="flex items-center gap-3 border-b border-line px-4 py-3">
            <PlayerAvatar name={ME.name} color={ME.color} size={32} ring="var(--brand)" />
            <div className="min-w-0 flex-1 text-[13px] leading-tight">
              <p className="font-semibold text-fg">{ME.name}</p>
              <p className="tabular text-fg-muted">{ME.rating}</p>
            </div>
            <p className="tabular flex items-baseline gap-1.5 text-[24px] font-bold text-fg">
              <span className="relative inline-block overflow-hidden">
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.span
                    key={revealed ? "4" : "3"}
                    initial={{ y: "-100%", opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    exit={{ y: "100%", opacity: 0 }}
                    transition={{ duration: 0.35, ease: EASE }}
                    className={cn("inline-block", revealed && "text-ok")}
                  >
                    {revealed ? 4 : 3}
                  </motion.span>
                </AnimatePresence>
              </span>
              <span className="text-line-strong">:</span>
              <span>3</span>
            </p>
            <div className="min-w-0 flex-1 text-right text-[13px] leading-tight">
              <p className="font-semibold text-fg">{OPPONENT.name}</p>
              <p className="tabular flex items-center justify-end gap-1.5 text-fg-muted">
                <span
                  className={cn(
                    "size-1.5 rounded-full bg-opp transition-opacity duration-300",
                    oppPicked && !revealed ? "opacity-100" : "opacity-0",
                  )}
                />
                {OPPONENT.rating}
              </p>
            </div>
            <PlayerAvatar name={OPPONENT.name} color={OPPONENT.color} size={32} ring="var(--opp)" />
          </div>

          {/* Server timer: drains while the question is open, settles once it closes */}
          <div className="flex items-center gap-3 px-4 pt-3">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-subtle">
              <motion.div
                className={cn(
                  "h-full origin-left rounded-full transition-colors duration-300",
                  revealed ? "bg-line-strong" : "bg-fg",
                )}
                animate={{ scaleX: secs / 60 }}
                initial={false}
                transition={{ duration: TICK_MS / 1000, ease: "linear" }}
              />
            </div>
            <span
              className={cn(
                "tabular w-8 text-right text-[13px] font-semibold transition-colors",
                revealed ? "text-fg-faint" : "text-fg",
              )}
            >
              {secs}s
            </span>
          </div>

          {/* Question */}
          <div className="space-y-2.5 px-4 py-4">
            <p className="text-[12px] text-fg-muted">Kvadrat tenglamalar · 7 / 7</p>
            <MathText className="text-[16px] font-medium text-fg">{"$x^2 - 5x + 6 = 0$ tenglama ildizlari yig‘indisi?"}</MathText>
            {OPTIONS.map((o, i) => {
              const isPick = picked && i === CORRECT;
              const correct = revealed && i === CORRECT;
              const oppWrong = revealed && i === OPP_PICK;
              return (
                <div
                  key={o}
                  className={cn(
                    "flex min-h-11 items-center gap-3 rounded-md border px-3 py-2 text-[14px] transition-[background-color,border-color] duration-300",
                    correct
                      ? "border-ok bg-ok-tint"
                      : oppWrong
                        ? "border-bad/60 bg-bad-tint"
                        : isPick
                          ? "border-brand bg-brand-tint"
                          : "border-line",
                  )}
                >
                  <span
                    className={cn(
                      "grid size-6 place-items-center rounded text-[11px] font-bold transition-colors duration-300",
                      correct
                        ? "bg-ok text-white"
                        : oppWrong
                          ? "bg-bad text-white"
                          : isPick
                            ? "bg-brand text-brand-fg"
                            : "bg-subtle text-fg-muted",
                    )}
                  >
                    {correct ? (
                      <Check className="size-3.5" strokeWidth={3} />
                    ) : oppWrong ? (
                      <X className="size-3.5" strokeWidth={3} />
                    ) : (
                      String.fromCharCode(65 + i)
                    )}
                  </span>
                  <MathText className="flex-1 text-fg">{o}</MathText>
                  <AnimatePresence initial={false}>
                    {oppPicked && i === OPP_PICK && (
                      <motion.span
                        initial={{ opacity: 0, x: 24, scale: 0.6 }}
                        animate={{ opacity: 1, x: 0, scale: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.45, ease: EASE }}
                      >
                        <PlayerAvatar name={OPPONENT.name} color={OPPONENT.color} size={22} />
                      </motion.span>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </div>
      </motion.div>

      {/* Status → result */}
      <div key={`${round}-${replays}`} className="relative h-14 border-t border-line">
        <AnimatePresence initial={false}>
          {ended ? (
            <motion.div
              key="end"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: fading ? 0 : 1, y: 0 }}
              exit={{ opacity: 0, transition: { duration: 0.15 } }}
              transition={{ duration: 0.4, ease: EASE }}
              className="absolute inset-0 flex items-center gap-3 bg-brand-tint px-4"
            >
              <Trophy className="size-4 text-ok" aria-hidden />
              <span className="text-[14px] font-bold text-fg">G‘alaba · 4:3</span>
              {done && (
                <button
                  type="button"
                  onClick={replay}
                  className="flex h-8 items-center gap-1.5 rounded-md px-2 text-[12px] font-semibold text-fg-muted transition-colors hover:bg-subtle hover:text-fg"
                >
                  <RotateCcw className="size-3.5" /> Qayta ko‘rish
                </button>
              )}
              <span className="ml-auto flex items-center gap-2" aria-hidden>
                <span className="tabular text-[20px] font-bold text-fg">
                  {animateIn ? <CountUp from={ME.rating} to={ME.rating + 14} ms={1100} /> : ME.rating + 14}
                </span>
                <motion.span
                  initial={animateIn ? { scale: 0.6, opacity: 0 } : false}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ delay: 0.5, duration: 0.3, ease: EASE }}
                  className="tabular rounded bg-elev px-1.5 py-0.5 text-[12px] font-bold text-ok"
                >
                  +14
                </motion.span>
              </span>
            </motion.div>
          ) : (
            <motion.div
              key={revealed ? "reveal" : picked ? "wait" : "pick"}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.12 } }}
              transition={{ duration: 0.2 }}
              aria-hidden
              className="absolute inset-0 flex items-center gap-2 px-4 text-[13px]"
            >
              {revealed ? (
                <>
                  <Check className="size-4 text-ok" strokeWidth={3} />
                  <span className="font-semibold text-ok">To‘g‘ri</span>
                  <span className="text-fg-muted">· Madina: xato</span>
                </>
              ) : (
                <span className="text-fg-muted">
                  {oppPicked ? "Ikkalangiz ham javob berdingiz" : picked ? "Raqib o‘ylayapti…" : "Variantni tanlang"}
                </span>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </figure>
  );
}
