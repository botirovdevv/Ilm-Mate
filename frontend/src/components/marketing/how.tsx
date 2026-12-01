"use client";

import { useRef, useState } from "react";
import { useInView, useMotionValueEvent, useScroll } from "motion/react";
import { Check, Flame, Target, Zap } from "lucide-react";
import { cn } from "@/lib/utils";
import { allTopics } from "@/mocks/db/content";
import { SectionTitle } from "./ui";

const STEPS = [
  { title: "Ro‘yxatdan o‘ting", text: "Maqsad va fanlarni tanlang, qisqa joylashtirish testini yeching — boshlang‘ich reyting tayyor." },
  { title: "Duel o‘ynang", text: "Bot yoki tengdosh bilan Blitz: 7 savol, har biriga 60 soniya. Ikkalangizga bir xil savollar." },
  { title: "Xatoni tahlil qiling", text: "Natija, raqib tanlovi va AI tushuntirishi bir joyda. Zaif mavzular keyingi qadamni ko‘rsatadi." },
];

// Real mastery figures from the demo content for three math topics.
const WEAK = ["trig", "log", "quadratic"]
  .map((id) => allTopics("math").find((t) => t.id === id)!)
  .map((t) => ({ name: t.name, pct: t.mastery }));

/** Sticky "three steps": scroll drives the active step on desktop; on phones the steps stack. */
export function How() {
  const section = useRef<HTMLElement>(null);
  const [active, setActive] = useState(0);
  const visible = useInView(section, { amount: 0.1 });
  const { scrollYProgress } = useScroll({ target: section, offset: ["start start", "end end"] });
  useMotionValueEvent(scrollYProgress, "change", (p) => setActive(Math.min(2, Math.floor(p * 3))));

  return (
    <section id="how" ref={section} data-paused={!visible} className="scroll-mt-24 px-4 sm:px-6 lg:h-[300vh]">
      <div className="py-20 sm:py-28 lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:justify-center lg:py-0">
        <SectionTitle title="Uch qadamda boshlang." />

        {/* Desktop: list + one scene */}
        <div className="mx-auto mt-14 hidden max-w-5xl grid-cols-[1fr_1.1fr] items-center gap-16 lg:grid">
          <ol className="relative space-y-2 border-l-2 border-m-line pl-8">
            <span
              className="absolute -left-[2px] top-0 w-[2px] bg-m-accent transition-transform duration-500 ease-out"
              style={{ height: "33.333%", transform: `translateY(${active * 100}%)` }}
              aria-hidden
            />
            {STEPS.map((s, i) => (
              <li key={s.title} className="py-3">
                <p className={cn("m-display flex items-baseline gap-3 text-[28px] font-bold transition-colors duration-300", i === active ? "text-m-ink" : "text-m-faint/60")}>
                  <span className={cn("tabular text-[16px]", i === active ? "text-m-accent-text" : "")}>{i + 1}</span>
                  {s.title}
                </p>
                <div className={cn("grid transition-[grid-template-rows,opacity] duration-500", i === active ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0")}>
                  <p className="overflow-hidden pl-7 pt-2 text-[16px] leading-relaxed text-m-muted">{s.text}</p>
                </div>
              </li>
            ))}
          </ol>
          <div className="rounded-[28px] bg-m-card/60 p-6 shadow-m">
            <div key={active} className="m-scene-in min-h-[360px]">
              <Scene i={active} />
            </div>
          </div>
        </div>

        {/* Phones / tablets: stacked */}
        <ol className="mx-auto mt-12 max-w-xl space-y-10 lg:hidden">
          {STEPS.map((s, i) => (
            <li key={s.title} className="space-y-4">
              <div>
                <p className="m-display flex items-baseline gap-3 text-[24px] font-bold text-m-ink">
                  <span className="tabular text-[15px] text-m-accent-text">{i + 1}</span>
                  {s.title}
                </p>
                <p className="mt-1.5 pl-7 text-[16px] leading-relaxed text-m-muted">{s.text}</p>
              </div>
              <div className="rounded-3xl bg-m-card/60 p-4 shadow-m">
                <Scene i={i} />
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Scene({ i }: { i: number }) {
  if (i === 0)
    return (
      <div className="space-y-3">
        <div className="m-bounce-in rounded-2xl bg-m-card p-5 shadow-m">
          <p className="text-[13px] font-medium text-m-muted">Maqsad</p>
          <p className="m-display mt-1 text-[24px] font-bold text-m-ink">DTM / Milliy sertifikat</p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {["Matematika", "Ona tili", "Fizika"].map((s, k) => (
              <span
                key={s}
                className={cn(
                  "flex items-center gap-1 rounded-full px-3 py-1.5 text-[13px] font-semibold",
                  k < 2 ? "bg-m-accent-tint text-m-accent-text" : "bg-m-sunk text-m-muted",
                )}
              >
                {k < 2 && <Check className="size-3.5" strokeWidth={3} />} {s}
              </span>
            ))}
          </div>
        </div>
        <div className="m-bounce-in rounded-2xl bg-m-card p-5 shadow-m" style={{ animationDelay: "120ms" }}>
          <div className="flex items-baseline justify-between">
            <p className="text-[13px] font-medium text-m-muted">Joylashtirish testi</p>
            <p className="tabular text-[13px] font-semibold text-m-ink">8 / 8</p>
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-m-line">
            <div className="m-fill h-full rounded-full bg-m-accent" style={{ animationDelay: "250ms" }} />
          </div>
          <p className="mt-3 text-[13px] text-m-muted">
            Boshlang‘ich reyting <strong className="tabular text-[15px] text-m-ink">1200</strong>
          </p>
        </div>
        <div className="flex justify-end">
          <span className="m-drift flex items-center gap-2 rounded-full border border-m-line bg-m-card px-3.5 py-2 text-[13px] font-semibold text-m-ink shadow-m">
            <span className="grid size-5 place-items-center rounded-full bg-m-accent text-m-accent-fg">
              <Check className="size-3" strokeWidth={3.5} />
            </span>
            Reja tayyor
          </span>
        </div>
      </div>
    );

  if (i === 1)
    return (
      <div className="space-y-3">
        <div className="m-bounce-in rounded-2xl bg-m-card p-5 shadow-m">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 rounded-full bg-m-accent-tint px-2.5 py-1 text-[12px] font-bold text-m-accent-text">
              <Flame className="size-3.5" /> Blitz · Matematika
            </span>
            <span className="tabular text-[14px] font-semibold text-m-ink">Savol 5 / 7</span>
          </div>
          <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-m-line">
            <div className="m-fill h-full w-[71%] rounded-full bg-m-ink" style={{ animationDelay: "200ms" }} />
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2">
            {[
              ["Madina", "1402", "3", false],
              ["Siz", "1386", "4", true],
            ].map(([n, r, s, me]) => (
              <div key={n as string} className={cn("rounded-xl p-3", me ? "bg-m-accent-tint" : "bg-m-sunk")}>
                <p className="text-[13px] text-m-muted">
                  {n} <span className="tabular">· {r}</span>
                </p>
                <p className="tabular m-display mt-1 text-[32px] font-bold text-m-ink">{s}</p>
              </div>
            ))}
          </div>
          <p className="mt-3 flex items-center justify-center gap-1.5 text-[13px] text-m-muted">Raqib javob berdi <Check className="size-3.5" strokeWidth={3} /></p>
        </div>
        <div className="flex justify-start">
          <span className="m-drift flex items-center gap-2 rounded-full border border-m-line bg-m-card px-3.5 py-2 text-[13px] font-semibold text-m-ink shadow-m">
            <Zap className="size-4 text-m-opp" /> Raqib topildi · ±75 reyting
          </span>
        </div>
      </div>
    );

  return (
    <div className="space-y-3">
      <div className="m-bounce-in rounded-2xl bg-m-card p-5 text-center shadow-m">
        <svg viewBox="0 0 200 110" className="mx-auto w-48" aria-hidden>
          <path d="M20 100 A80 80 0 0 1 180 100" fill="none" stroke="var(--m-line)" strokeWidth="14" strokeLinecap="round" />
          <path
            d="M20 100 A80 80 0 0 1 180 100"
            fill="none"
            stroke="var(--m-accent)"
            strokeWidth="14"
            strokeLinecap="round"
            pathLength={300}
            strokeDasharray="300"
            strokeDashoffset={300 * (1 - 0.7)}
            className="m-gauge"
            style={{ ["--gauge-len" as string]: 300 }}
          />
        </svg>
        <p className="tabular m-display -mt-12 text-[38px] font-bold text-m-ink">1400</p>
        <p className="text-[13px] text-m-muted">Matematika · Ekspert</p>
      </div>
      <div className="m-bounce-in rounded-2xl bg-m-card p-5 shadow-m" style={{ animationDelay: "120ms" }}>
        <p className="text-[13px] font-medium text-m-muted">Zaif mavzular</p>
        <div className="mt-3 space-y-3">
          {WEAK.map((t, k) => (
            <div key={t.name}>
              <div className="flex justify-between text-[13px]">
                <span className="font-medium text-m-ink">{t.name}</span>
                <span className="tabular text-m-muted">{t.pct}%</span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-m-line">
                <div
                  className={cn("m-fill h-full rounded-full", t.pct < 50 ? "bg-m-bad" : t.pct < 70 ? "bg-m-opp" : "bg-m-accent")}
                  style={{ width: `${t.pct}%`, animationDelay: `${250 + k * 120}ms` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="flex justify-end">
        <span className="m-drift flex items-center gap-2 rounded-full border border-m-line bg-m-card px-3.5 py-2 text-[13px] font-semibold text-m-ink shadow-m">
          <Target className="size-4 text-m-accent-text" /> Keyingi qadam: {WEAK[0].name} mashqi
        </span>
      </div>
    </div>
  );
}
