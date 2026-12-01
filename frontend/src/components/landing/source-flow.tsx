"use client";

import { useRef } from "react";
import { motion, useInView, type Variants } from "motion/react";
import { ArrowRight, FileText, QrCode, Sparkles } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { pressKey } from "@/components/game/press-key";
import { EASE, revealState, useHydrated } from "./motion";

// Source → test → link hand off in order, once, when the row scrolls in.
const stage: Variants = {
  hidden: { opacity: 0.25, transition: { duration: 0 } },
  shown: (i: number) => ({ opacity: 1, transition: { delay: i * 0.5, duration: 0.4, ease: EASE } }),
};
const bar: Variants = {
  hidden: { scaleY: 0.2, opacity: 0.3, transition: { duration: 0 } },
  shown: (i: number) => ({ scaleY: 1, opacity: 1, transition: { delay: 0.6 + i * 0.05, duration: 0.25, ease: EASE } }),
};
const arrow: Variants = {
  hidden: { opacity: 0, x: -6, transition: { duration: 0 } },
  shown: (delay: number) => ({ opacity: 1, x: 0, transition: { delay, duration: 0.3, ease: EASE } }),
};

/** Notebook → AI test → duel link: three stages that hand off to each other once, in order. */
export function SourceFlow() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.4 });
  const state = revealState(useHydrated(), inView);

  return (
    <section id="notebook" className="scroll-mt-16 border-y border-line bg-elev/40">
      <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <div className="flex flex-col items-start justify-between gap-5 md:flex-row md:items-end">
          <div className="space-y-3">
            <h2 className="text-[28px] font-bold tracking-[-0.02em] text-fg sm:text-[32px]">O‘z konspektingizdan duel</h2>
            <p className="max-w-lg text-[16px] leading-relaxed text-fg-muted">
              PDF yoki konspekt yuklang — AI undan test tuzadi. Testni havola yoki QR orqali do‘stingizga duel qilib yuboring.
            </p>
          </div>
          <Link href="/notebooks" className={pressKey({ tone: "plain", size: "lg" })}>
            Notebook’ni ochish <ArrowRight />
          </Link>
        </div>

        <motion.div ref={ref} initial={false} animate={state} className="mt-10 grid items-stretch gap-3 md:grid-cols-[1fr_auto_1fr_auto_1fr]">
          <motion.div custom={0} variants={stage} className="flex items-center gap-4 rounded-lg bg-canvas ring-1 ring-line dark:ring-0 p-5">
            <span className="grid size-12 shrink-0 place-items-center rounded-md bg-bad-tint text-bad">
              <FileText className="size-6" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-[15px] font-bold text-fg">Kvadrat_tenglamalar.pdf</p>
              <p className="text-[13px] text-fg-muted">Manba yuklandi</p>
            </div>
          </motion.div>

          <Arrow delay={0.3} />

          <motion.div custom={1} variants={stage} className="space-y-3 rounded-lg bg-canvas ring-1 ring-line dark:ring-0 p-5">
            <p className="flex items-center gap-2 text-[15px] font-bold text-fg">
              <Sparkles className="size-4 text-brand-text" /> AI test tuzdi
            </p>
            <div className="flex gap-1" aria-hidden>
              {Array.from({ length: 10 }, (_, i) => (
                <motion.span
                  key={i}
                  custom={i}
                  variants={bar}
                  className="h-5 flex-1 origin-bottom rounded-sm bg-brand"
                />
              ))}
            </div>
            <p className="tabular text-[13px] text-fg-muted">10 savol · Matematika</p>
          </motion.div>

          <Arrow delay={0.8} />

          <motion.div custom={2} variants={stage} className="flex items-center gap-4 rounded-lg bg-canvas ring-1 ring-line dark:ring-0 p-5">
            <span className="grid size-12 shrink-0 place-items-center rounded-md bg-fg text-canvas">
              <QrCode className="size-7" />
            </span>
            <div className="min-w-0">
              <p className="text-[15px] font-bold text-fg">Do‘stga duel</p>
              <p className="tabular truncate text-[13px] text-fg-muted">/d/7KQ2 · havola yoki QR</p>
            </div>
          </motion.div>
        </motion.div>
      </div>
    </section>
  );
}

function Arrow({ delay }: { delay: number }) {
  return (
    <div className="flex items-center justify-center text-fg-faint" aria-hidden>
      <motion.span custom={delay} variants={arrow} className="rotate-90 md:rotate-0"
      >
        <ArrowRight className="size-5" />
      </motion.span>
    </div>
  );
}
