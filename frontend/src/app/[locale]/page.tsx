"use client";

import { MotionConfig } from "motion/react";
import { ArrowRight, Swords } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Logo } from "@/components/brand/logo";
import { pressKey } from "@/components/game/press-key";
import { ThemeToggle } from "@/components/shell/theme-toggle";
import { DuelDemo } from "@/components/landing/duel-demo";
import { Modes } from "@/components/landing/modes";
import { Steps } from "@/components/landing/steps";
import { TitleLadder } from "@/components/landing/title-ladder";
import { SourceFlow } from "@/components/landing/source-flow";
import { Features } from "@/components/landing/features";
import { Faq, FinalCta } from "@/components/landing/faq";
import { SUBJECT_TREE } from "@/mocks/db/content";

const NAV = [
  { href: "#how", label: "Qanday ishlaydi" },
  { href: "#modes", label: "Rejimlar" },
  { href: "#features", label: "Imkoniyatlar" },
  { href: "#faq", label: "Savollar" },
];

/**
 * Hero entrance in CSS, not JS: the server HTML is already the final frame, so the headline
 * shows on slow connections before hydration, and nothing moves under reduced motion.
 */
const HERO_CSS = `
@media (prefers-reduced-motion: no-preference) {
  @keyframes hero-unmask { from { clip-path: inset(0 0 100% 0); transform: translateY(18px); } to { clip-path: inset(0 0 0 0); transform: none; } }
  @keyframes hero-fade { from { opacity: 0; } to { opacity: 1; } }
  @keyframes hero-panel { from { opacity: 0; transform: translateY(24px); filter: blur(6px); } to { opacity: 1; transform: none; filter: none; } }
  .hero-line { animation: hero-unmask 700ms cubic-bezier(0.16, 1, 0.3, 1) both; }
  .hero-fade { animation: hero-fade 500ms ease-out 450ms both; }
  .hero-panel { animation: hero-panel 800ms cubic-bezier(0.16, 1, 0.3, 1) 250ms both; }
}`;

export default function LandingPage() {
  return (
    <MotionConfig reducedMotion="user">
      <style>{HERO_CSS}</style>
      <div className="min-h-dvh overflow-x-clip bg-canvas">
        <header className="sticky top-0 z-30 border-b border-line bg-canvas/90 backdrop-blur">
          <div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-4 sm:px-6">
            <Logo />
            <nav className="hidden items-center gap-5 text-[14px] font-medium text-fg-muted md:flex">
              {NAV.map((n) => (
                <a key={n.href} href={n.href} className="transition-colors hover:text-fg">
                  {n.label}
                </a>
              ))}
            </nav>
            <div className="ml-auto flex items-center gap-2">
              <ThemeToggle />
              <Link
                href="/login"
                className={pressKey({
                  tone: "ghost",
                  size: "sm",
                  className: "hidden sm:inline-flex",
                })}
              >
                Kirish
              </Link>
              <Link href="/login" className={pressKey({ tone: "primary", size: "sm" })}>
                Boshlash
              </Link>
            </div>
          </div>
        </header>

        <section className="mx-auto grid max-w-6xl items-center gap-12 px-4 pb-20 pt-12 sm:px-6 lg:grid-cols-[1.2fr_1fr] lg:pt-24">
          <div className="space-y-7">
            <h1 className="text-[40px] font-bold leading-[1.05] tracking-[-0.03em] text-fg sm:text-[60px]">
              <span className="hero-line block" style={{ animationDelay: "80ms" }}>
                Bilimingizni duelda sinang.
              </span>
              <span className="hero-line block text-fg-muted" style={{ animationDelay: "200ms" }}>
                Xatoni birga tahlil qiling.
              </span>
            </h1>
            <p className="hero-fade hidden max-w-lg text-[17px] leading-relaxed text-fg-muted sm:block">
              Istalgan fan bo‘yicha tengdoshingiz bilan jonli test-duel, har fan uchun reyting va duel’dan keyin birgalikdagi
              tahlil. O‘zbek tilida, DTM va milliy sertifikat bo‘yicha.
            </p>
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              <Link href="/duel/live?subject=math&mode=blitz&rated=0&bot=1" className={pressKey({ tone: "primary", size: "xl" })}>
                <Swords /> Demo duel (bot bilan)
              </Link>
              <Link href="/home" className={pressKey({ tone: "plain", size: "xl" })}>
                Platformani ko‘rish <ArrowRight />
              </Link>
            </div>
            <div className="space-y-3">
              <p className="text-[13px] text-fg-faint">Ro‘yxatdan o‘tmasdan · bir bosishda</p>
              <ul className="flex flex-wrap gap-2" aria-label="Fanlar">
                {SUBJECT_TREE.map((s) => (
                  <li key={s.id}>
                    <Link
                      href={`/duel/live?subject=${s.id}&mode=blitz&rated=0&bot=1`}
                      className="flex h-9 items-center gap-2 rounded-md bg-elev ring-1 ring-line dark:ring-0 px-3 text-[13px] font-semibold text-fg transition-colors hover:bg-subtle"
                    >
                      <span className="size-2 rounded-full" style={{ background: s.color }} aria-hidden />
                      {s.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <div className="hero-panel">
            <DuelDemo />
          </div>
        </section>

        <Steps />
        <Modes />
        <TitleLadder />
        <SourceFlow />
        <Features />

        <section id="teachers" className="border-t border-line">
          <div className="mx-auto flex max-w-6xl flex-col items-start gap-6 px-4 py-16 sm:px-6 md:flex-row md:items-center md:justify-between">
            <div className="space-y-2">
              <h2 className="text-[24px] font-bold tracking-[-0.02em] text-fg">O‘quv markazlari va maktablar uchun</h2>
              <p className="max-w-xl text-[15px] text-fg-muted">
                Sinf yarating, 6 xonali kod bilan o‘quvchilarni qo‘shing, topshiriq bering va sinf turnirini bir tugma bilan
                boshlang.
              </p>
            </div>
            <Link href="/teacher" className={pressKey({ tone: "plain", size: "lg" })}>
              O‘qituvchi paneli <ArrowRight />
            </Link>
          </div>
        </section>

        <Faq />
        <FinalCta />

        <footer className="border-t border-line">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-8 text-[13px] text-fg-faint sm:px-6">
            <Logo />
            <span>AKHU Hackathon · League 2 · EdTech</span>
          </div>
        </footer>
      </div>
    </MotionConfig>
  );
}
