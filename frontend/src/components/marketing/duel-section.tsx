"use client";

import { Check, Swords, X } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { useReveal } from "./motion";
import { CheckList, pill } from "./ui";

/** Duel pitch: a live score card beside the rules. */
export function DuelSection() {
  const [ref, reveal] = useReveal<HTMLDivElement>(0.3);
  return (
    <section className="px-4 py-24 sm:px-6 sm:py-32">
      <div ref={ref} data-reveal={reveal} className="mx-auto grid max-w-5xl items-center gap-12 md:grid-cols-2 md:gap-16">
        <div className="m-anim m-bounce-in order-2 rounded-3xl bg-m-card p-6 shadow-m-lg md:order-1">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2">
              <span className="flex items-center gap-1.5 rounded-full bg-m-accent-tint px-2.5 py-1 text-[12px] font-bold text-m-accent-text">
                <Swords className="size-3.5" /> Duel
              </span>
              <span className="rounded-full border border-m-line px-2 py-0.5 text-[11px] font-semibold text-m-muted">Namuna</span>
            </span>
            <span className="tabular text-[15px] font-semibold text-m-ink">Savol 5 / 7</span>
          </div>
          <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-m-line">
            <div className="m-anim m-fill h-full w-[71%] rounded-full bg-m-accent" style={{ animationDelay: "300ms" }} />
          </div>
          <div className="mt-5 grid grid-cols-2 gap-3">
            {[
              { n: "Madina", r: 1402, s: 3, me: false },
              { n: "Siz", r: 1386, s: 4, me: true },
            ].map((p, i) => (
              <div
                key={p.n}
                className={cn("m-anim m-bounce-in rounded-2xl p-4", p.me ? "bg-m-accent-tint" : "bg-m-sunk")}
                style={{ animationDelay: `${200 + i * 120}ms` }}
              >
                <p className="text-[14px] text-m-muted">
                  {p.n} <span className="tabular">· {p.r}</span>
                </p>
                <p className="tabular m-display mt-1 text-[44px] font-bold leading-none text-m-ink">{p.s}</p>
              </div>
            ))}
          </div>
          {/* Per-question results: icon + colour, never colour alone */}
          <div className="mt-4 flex items-center gap-1.5">
            {[1, 1, 0, 1, 1, 2, 2].map((v, i) => (
              <span
                key={i}
                className={cn(
                  "grid size-6 place-items-center rounded-full",
                  v === 1 ? "bg-m-accent-tint text-m-accent-text" : v === 0 ? "bg-m-bad-tint text-m-bad" : "border border-dashed border-m-line-strong",
                )}
              >
                {v === 1 ? <Check className="size-3.5" strokeWidth={3} /> : v === 0 ? <X className="size-3.5" strokeWidth={3} /> : null}
              </span>
            ))}
            <span className="ml-auto text-[13px] text-m-muted">4 to‘g‘ri · 1 xato</span>
          </div>
          <p className="mt-4 flex items-center justify-center gap-1.5 text-[14px] text-m-muted">Raqib javob berdi <Check className="size-3.5" strokeWidth={3} /></p>
        </div>

        <div className="order-1 space-y-6 md:order-2">
          <h2 className="m-display text-[34px] font-bold leading-[1.05] text-m-ink sm:text-[48px]">Do‘stingizni duelga chaqiring.</h2>
          <p className="text-[17px] leading-relaxed text-m-muted sm:text-[19px]">
            Matematika, fizika, ona tili yoki tarix — havola yuboring yoki tengdoshingiz bilan avtomatik juftlaning. Kim tezroq va aniqroq?
          </p>
          <CheckList
            items={[
              { strong: "7 savol", text: "osondan qiyinga. Ikkalangizga bir xil savol." },
              { strong: "60 soniya", text: "har savolga. Bullet va Rapid rejimlari ham bor." },
              { strong: "Glicko-2 reyting", text: "kuchliroq raqibni yutsangiz ko‘proq ball." },
            ]}
          />
          <Link href="/duel/live?subject=math&mode=blitz&rated=0&bot=1" className={pill.primary}>
            <Swords /> Duelni boshlash
          </Link>
        </div>
      </div>
    </section>
  );
}
