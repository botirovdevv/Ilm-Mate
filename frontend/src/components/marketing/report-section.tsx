"use client";

import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { useReveal } from "./motion";
import { CheckList, pill } from "./ui";

// An example rating history (demo profile), oldest → newest.
const HISTORY = [1200, 1238, 1264, 1251, 1309, 1342, 1386, 1400];

/** After every duel: rating trend and per-subject breakdown. */
export function ReportSection() {
  const [ref, reveal] = useReveal<HTMLDivElement>(0.3);
  const min = 1150;
  const max = 1420;
  return (
    <section className="bg-m-card px-4 py-24 sm:px-6 sm:py-32">
      <div ref={ref} data-reveal={reveal} className="mx-auto grid max-w-5xl items-center gap-12 md:grid-cols-2 md:gap-16">
        <div className="space-y-6">
          <h2 className="m-display text-[34px] font-bold leading-[1.05] text-m-ink sm:text-[48px]">Har xato — keyingi qadam uchun ma’lumot.</h2>
          <p className="text-[17px] leading-relaxed text-m-muted sm:text-[19px]">
            Duel tugagach siz natijani, raqib tanlovini, har savolning to‘g‘ri javobi va tushuntirishini hamda reytingingiz qanday o‘zgarganini
            bir joyda ko‘rasiz.
          </p>
          <CheckList
            items={[
              { text: "Savolma-savol tahlil va AI tushuntirish" },
              { text: "Fan va mavzu bo‘yicha zaif joylar" },
              { text: "Har fan uchun reyting tarixi" },
            ]}
          />
          <Link href="/duel/live?subject=math&mode=blitz&rated=0&bot=1" className={pill.primary}>
            Birinchi duelni o‘ynash
          </Link>
        </div>

        <div className="m-anim m-bounce-in rounded-3xl bg-m-sunk p-6">
          <div className="flex items-baseline justify-between">
            <p className="flex items-center gap-2 text-[14px] text-m-muted">Reyting · Matematika Blitz <span className="rounded-full border border-m-line px-2 py-0.5 text-[11px] font-semibold text-m-muted">Namuna</span></p>
            <span className="rounded-full bg-m-accent-tint px-2 py-0.5 text-[12px] font-bold text-m-accent-text">+200</span>
          </div>
          <p className="tabular m-display mt-1 text-[52px] font-bold leading-none text-m-ink">1400</p>
          <div className="mt-4 grid grid-cols-2 gap-3">
            {[
              ["Matematika", 1400, 70],
              ["Ona tili", 1288, 52],
            ].map(([n, r, w], i) => (
              <div key={n as string} className="rounded-2xl bg-m-card p-4">
                <p className="text-[13px] text-m-muted">{n}</p>
                <p className="tabular mt-0.5 text-[24px] font-bold text-m-ink">{r}</p>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-m-line">
                  <div className="m-anim m-fill h-full rounded-full bg-m-accent" style={{ width: `${w}%`, animationDelay: `${300 + i * 120}ms` }} />
                </div>
              </div>
            ))}
          </div>
          {/* Bars rise left to right */}
          <div className="mt-6 flex h-36 items-end gap-2" aria-label="Reyting tarixi: 1200 dan 1400 gacha" role="img">
            {HISTORY.map((v, i) => {
              const last = i === HISTORY.length - 1;
              return (
                <div key={i} className="flex flex-1 flex-col items-center gap-1.5">
                  <div
                    className={cn("m-anim m-rise w-full rounded-lg", last ? "bg-m-accent" : "bg-m-line-strong")}
                    style={{ height: `${((v - min) / (max - min)) * 112}px`, animationDelay: `${200 + i * 70}ms` }}
                  />
                  <span className={cn("tabular text-[11px]", last ? "font-bold text-m-ink" : "text-m-muted")}>{v}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
