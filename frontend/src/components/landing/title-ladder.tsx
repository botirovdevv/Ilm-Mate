"use client";

import { useRef } from "react";
import { motion, useInView, useReducedMotion } from "motion/react";
import { Bot, Crown } from "lucide-react";
import { TITLES, titleFor } from "@/lib/rating";
import { cn } from "@/lib/utils";
import { EASE, useCountUp } from "./motion";

const START = 1200;
const AFTER = 1400;

function range(i: number) {
  const t = TITLES[i];
  if (i === 0) return `${t.min}+`;
  if (!Number.isFinite(t.min)) return `< ${TITLES[i - 1].min}`;
  return `${t.min}–${TITLES[i - 1].min - 1}`;
}

/** PRD §4.9 titles. The "Siz" marker climbs from the start rating as the section scrolls in. */
export function TitleLadder() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.5 });
  const reduce = !!useReducedMotion();
  const rating = useCountUp(START, AFTER, inView, reduce ? 0 : 900, "linear");
  const current = titleFor(rating).key;

  return (
    <section id="rating" className="mx-auto grid max-w-6xl scroll-mt-16 items-center gap-10 px-4 py-20 sm:px-6 lg:grid-cols-2">
      <div className="space-y-5">
        <h2 className="text-[28px] font-bold tracking-[-0.02em] text-fg sm:text-[32px]">Reyting halol topiladi</h2>
        <p className="max-w-md text-[16px] leading-relaxed text-fg-muted">
          Hamma {START} dan boshlaydi. Reyting Glicko-2 bilan hisoblanadi: kuchli raqibni yutsangiz ko‘proq, kuchsizga yutqazsangiz
          ko‘proq yo‘qotasiz. Har fan va rejim — alohida.
        </p>
        <p className="flex items-center gap-2 text-[14px] text-fg-faint">
          <Bot className="size-4" /> Bot bilan o‘yinlar reytingga ta’sir qilmaydi.
        </p>
      </div>

      <div ref={ref} className="overflow-hidden rounded-lg bg-elev ring-1 ring-line dark:ring-0">
        {TITLES.map((t, i) => {
          const active = t.key === current;
          return (
            <div
              key={t.key}
              className={cn(
                "relative flex min-h-12 items-center gap-3 border-b border-line px-4 py-2.5 last:border-b-0",
                active && "text-fg",
              )}
            >
              {active && (
                <motion.span
                  layoutId="ladder-active"
                  className="absolute inset-0 bg-brand-tint"
                  transition={{ duration: reduce ? 0 : 0.5, ease: EASE }}
                />
              )}
              <span className="relative flex w-5 justify-center">
                {i === 0 ? <Crown className="size-4 text-opp" /> : <span className="size-1.5 rounded-full bg-line-strong" />}
              </span>
              <span className={cn("relative flex-1 text-[15px] font-semibold", active ? "text-fg" : "text-fg-muted")}>{t.uz}</span>
              {active && (
                <motion.span
                  layoutId="ladder-you"
                  transition={{ duration: reduce ? 0 : 0.5, ease: EASE }}
                  className="tabular relative rounded bg-fg px-2 py-0.5 text-[13px] font-bold text-canvas"
                >
                  Siz · {rating}
                </motion.span>
              )}
              <span className="tabular relative w-24 text-right text-[13px] text-fg-faint">{range(i)}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
