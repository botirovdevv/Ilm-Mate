"use client";

import { useRef } from "react";
import { motion, useInView, useReducedMotion, type Variants } from "motion/react";
import { Check, Sparkles, X } from "lucide-react";
import { MathText } from "@/components/game/math-text";
import { cn } from "@/lib/utils";
import { EASE, revealState, useHydrated } from "./motion";

const PIPS = [1, 1, 0, 1, 1, 0, 1];

// Order: pips land (0–0.75s) → the explanation is written (0.8–1.7s) → the rating chip (1.8s).
const pip: Variants = {
  hidden: { opacity: 0, scale: 0.5, transition: { duration: 0 } },
  shown: (i: number) => ({ opacity: 1, scale: 1, transition: { delay: 0.15 + i * 0.08, duration: 0.3, ease: EASE } }),
};
const wipe: Variants = {
  hidden: { clipPath: "inset(0 100% 0 0)", transition: { duration: 0 } },
  shown: { clipPath: "inset(0 0% 0 0)", transition: { delay: 0.8, duration: 0.9, ease: EASE } },
};
// Reduced motion: the explanation fades in instead of being wiped left-to-right.
const fadeIn: Variants = {
  hidden: { opacity: 0, transition: { duration: 0 } },
  shown: { opacity: 1, transition: { delay: 0.8, duration: 0.4 } },
};
const chip: Variants = {
  hidden: { opacity: 0, y: 6, transition: { duration: 0 } },
  shown: { opacity: 1, y: 0, transition: { delay: 1.8, duration: 0.3, ease: EASE } },
};

/** Duel → Review → Rating, played once in that order when the section scrolls in. */
export function Steps() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.35 });
  const hydrated = useHydrated();
  const prefersReduced = useReducedMotion();
  const state = revealState(hydrated, inView);
  const explain = hydrated && prefersReduced ? fadeIn : wipe;

  return (
    <section id="how" className="scroll-mt-16 border-y border-line bg-elev/40">
      <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <h2 className="text-[28px] font-bold tracking-[-0.02em] text-fg sm:text-[32px]">Bir duel — uch qadam</h2>
        <motion.div ref={ref} initial={false} animate={state} className="mt-10 grid gap-3 md:grid-cols-3">
          <Step title="7 savol, bir vaqtda" text="Ikkalangizga bir xil savollar. Taymer serverda — hamma uchun adolatli.">
            <div className="flex gap-1">
              {PIPS.map((ok, i) => (
                <motion.span
                  key={i}
                  custom={i}
                  variants={pip}
                  className={cn("grid size-8 place-items-center rounded", ok ? "bg-ok-tint text-ok" : "bg-bad-tint text-bad")}
                >
                  {ok ? <Check className="size-4" strokeWidth={3} /> : <X className="size-4" strokeWidth={3} />}
                </motion.span>
              ))}
            </div>
          </Step>

          <Step title="Xato — darsga aylanadi" text="Raqib nimani tanlagani va AI tushuntirishi bitta sahifada.">
            <motion.div variants={explain} className="flex gap-2 rounded-md bg-brand-tint px-3 py-2.5 text-[13px] leading-relaxed text-fg">
              <Sparkles className="mt-0.5 size-4 shrink-0 text-brand-text" />
              <MathText>{"Yig‘indi ko‘paytma ($c/a$) bilan adashtirildi. Viyet: $x_1 + x_2 = -b/a = 5$."}</MathText>
            </motion.div>
          </Step>

          <Step title="Mahorat raqamda" text="Har fan va rejim uchun alohida reyting. Kuchliroq raqibni yutsangiz — ko‘proq ball.">
            <p className="tabular flex items-baseline gap-2 text-[38px] font-bold leading-none tracking-[-0.02em] text-fg">
              1400
              <motion.span variants={chip} className="rounded bg-ok-tint px-1.5 py-0.5 text-[15px] text-ok">
                +14
              </motion.span>
            </p>
          </Step>
        </motion.div>
      </div>
    </section>
  );
}

function Step({ title, text, children }: { title: string; text: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3 rounded-lg bg-canvas p-5 ring-1 ring-line dark:ring-0">
      <p className="text-[18px] font-bold text-fg">{title}</p>
      <p className="text-[14px] leading-relaxed text-fg-muted">{text}</p>
      <div className="mt-auto pt-2">{children}</div>
    </div>
  );
}
