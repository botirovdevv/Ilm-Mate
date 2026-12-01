import { ArrowRight, CalendarClock, Flame, Timer, Zap } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { MODE_CONFIG, type DuelMode } from "@/lib/types/domain";
import { cn } from "@/lib/utils";

const MODES: { mode: DuelMode; name: string; icon: typeof Zap; color: string; href: string; time: string; main?: boolean }[] = [
  { mode: "bullet", name: "Bullet", icon: Zap, color: "var(--opp)", href: "/duel/live?subject=math&mode=bullet&rated=0&bot=1", time: "2,5 daqiqa" },
  { mode: "blitz", name: "Blitz", icon: Flame, color: "var(--brand)", href: "/duel/live?subject=math&mode=blitz&rated=0&bot=1", time: "7 daqiqa", main: true },
  { mode: "rapid", name: "Rapid", icon: Timer, color: "var(--info)", href: "/duel/live?subject=math&mode=rapid&rated=0&bot=1", time: "15 daqiqa" },
  { mode: "daily", name: "Kunlik", icon: CalendarClock, color: "var(--fg-muted)", href: "/daily-duels", time: "o‘z vaqtingizda" },
];

/** Duel modes as real launch points: each card starts a demo duel in that mode. */
export function Modes() {
  return (
    <section id="modes" className="mx-auto max-w-6xl scroll-mt-16 px-4 py-20 sm:px-6">
      <h2 className="text-[28px] font-bold tracking-[-0.02em] text-fg sm:text-[32px]">Vaqtingizga qarab rejim</h2>
      <div className="mt-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {MODES.map(({ mode, name, icon: Icon, color, href, time, main }) => {
          const { questions, secondsPerQuestion } = MODE_CONFIG[mode];
          return (
            <Link
              key={mode}
              href={href}
              className={cn(
                "group relative flex flex-col gap-4 rounded-lg bg-elev ring-1 ring-line dark:ring-0 p-4 transition-colors hover:bg-subtle sm:p-5",
                main && "ring-2 ring-brand dark:ring-2",
              )}
            >
              <div className="flex items-center gap-2">
                <Icon className="size-5" style={{ color }} />
                <span className="text-[17px] font-bold text-fg">{name}</span>
                {main && (
                  <span className="ml-auto rounded bg-brand px-1.5 py-0.5 text-[11px] font-bold text-brand-fg">Asosiy</span>
                )}
              </div>
              <p className="tabular text-[22px] font-bold leading-none text-fg sm:text-[26px]">
                {questions} <span className="text-fg-faint">×</span> {mode === "daily" ? "1 kun" : `${secondsPerQuestion}s`}
              </p>
              {/* One segment per question; they light up in order on hover/focus. */}
              <div className="flex gap-1" aria-hidden>
                {Array.from({ length: questions }, (_, i) => (
                  <span key={i} className="h-1.5 flex-1 overflow-hidden rounded-full bg-line">
                    <span
                      className="block h-full w-full origin-left scale-x-0 rounded-full transition-transform duration-200 ease-out group-hover:scale-x-100 group-focus-visible:scale-x-100"
                      style={{ background: color, transitionDelay: `${i * 35}ms` }}
                    />
                  </span>
                ))}
              </div>
              <div className="flex items-center justify-between text-[13px] text-fg-muted">
                <span>{time}</span>
                <ArrowRight className="size-4 transition-transform duration-200 group-hover:translate-x-0.5" />
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
