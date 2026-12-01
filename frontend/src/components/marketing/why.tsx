"use client";

import { BookOpenCheck, GraduationCap, LineChart, NotebookPen, Sparkles, Swords, Trophy, Users, Video, X } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { useReveal } from "./motion";
import { SectionTitle } from "./ui";

const ALSO = [
  { icon: NotebookPen, label: "PDF’dan AI test", href: "/notebooks" },
  { icon: Video, label: "Study Room", href: "/rooms" },
  { icon: Trophy, label: "Liga va turnirlar", href: "/league" },
  { icon: Users, label: "Do‘stlar va reyting jadvali", href: "/leaderboard" },
  { icon: GraduationCap, label: "O‘qituvchi paneli", href: "/teacher" },
];

export function Why() {
  const [ref, reveal] = useReveal<HTMLDivElement>(0.25);
  return (
    <section id="why" className="scroll-mt-24 px-4 py-24 sm:px-6 sm:py-32">
      <SectionTitle
        title={
          <>
            Test yechish yetarli emas.
            <br className="hidden sm:block" /> Xatodan o‘rganish kerak.
          </>
        }
        lead="Ilm-Mate sizni tengdoshingiz bilan raqobatga chorlaydi, har xatoni birga tahlil qiladi va mahoratingizni raqamda ko‘rsatadi."
      />

      <div ref={ref} data-reveal={reveal} className="mx-auto mt-14 grid max-w-5xl gap-4 md:grid-cols-3">
        <Card i={0} icon={Swords} tone="bg-m-accent text-m-accent-fg" title="Jonli duel" text="Darajasi teng raqib, ikkalangizga bir xil savollar. Taymer serverda — hamma uchun adolatli.">
          <div className="grid grid-cols-3 gap-1.5 text-center">
            {[
              ["Bullet", "5×30s"],
              ["Blitz", "7×60s"],
              ["Rapid", "10×90s"],
            ].map(([n, t]) => (
              <span
                key={n}
                className={cn(
                  "rounded-xl px-1 py-2 text-[12px] font-semibold",
                  n === "Blitz" ? "bg-m-accent text-m-accent-fg" : "bg-m-sunk text-m-muted",
                )}
              >
                {n}
                <span className="tabular block text-[11px] font-medium opacity-80">{t}</span>
              </span>
            ))}
          </div>
        </Card>

        <Card i={1} icon={BookOpenCheck} tone="bg-m-ink text-m-card" title="Duel Review" text="Duel’dan keyin savollarni raqib bilan birga ko‘ring. AI xatoning sababini tushuntiradi.">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 rounded-xl bg-m-bad-tint px-3 py-2 text-[13px] text-m-ink">
              <X className="size-4 text-m-bad" strokeWidth={3} /> Siz tanladingiz: <strong className="tabular">6</strong>
            </div>
            <div className="flex items-center gap-2 rounded-xl bg-m-accent-tint px-3 py-2 text-[13px] text-m-ink">
              <Sparkles className="size-4 text-m-accent-text" /> Viyet: yig‘indi <strong className="tabular">−b/a = 5</strong>
            </div>
          </div>
        </Card>

        <Card i={2} icon={LineChart} tone="bg-m-opp text-white" title="Halol reyting" text="Har fan va rejim uchun alohida Glicko-2 reyting. Kuchliroq raqibni yutsangiz — ko‘proq ball.">
          <div className="rounded-xl bg-m-sunk p-3">
            <div className="flex items-baseline justify-between">
              <span className="tabular text-[22px] font-bold text-m-ink">1400</span>
              <span className="rounded-full bg-m-accent-tint px-2 py-0.5 text-[12px] font-bold text-m-accent-text">+14 · Ekspert</span>
            </div>
            <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-m-line">
              <div className="m-anim m-fill h-full w-[70%] rounded-full bg-m-accent" style={{ animationDelay: "500ms" }} />
            </div>
          </div>
        </Card>
      </div>

      <div className="mx-auto mt-12 max-w-4xl text-center">
        <p className="text-[15px] text-m-muted">Shuningdek, hammasi bitta platformada:</p>
        <ul className="mt-4 flex flex-wrap justify-center gap-2">
          {ALSO.map(({ icon: Icon, label, href }) => (
            <li key={label}>
              <Link
                href={href}
                className="flex h-10 items-center gap-2 rounded-full border border-m-line bg-m-card px-4 text-[14px] font-medium text-m-ink transition-colors hover:border-m-line-strong"
              >
                <Icon className="size-4 text-m-accent-text" /> {label}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Card({
  i,
  icon: Icon,
  tone,
  title,
  text,
  children,
}: {
  i: number;
  icon: typeof Swords;
  tone: string;
  title: string;
  text: string;
  children: React.ReactNode;
}) {
  return (
    <div className="m-anim m-bounce-in flex flex-col rounded-3xl bg-m-card p-6 shadow-m" style={{ animationDelay: `${i * 110}ms` }}>
      <span className={cn("grid size-11 place-items-center rounded-xl", tone)}>
        <Icon className="size-5" />
      </span>
      <h3 className="m-display mt-5 text-[22px] font-bold text-m-ink">{title}</h3>
      <p className="mt-2 text-[15px] leading-relaxed text-m-muted">{text}</p>
      <div className="mt-auto pt-6">{children}</div>
    </div>
  );
}
