"use client";

import { useRef } from "react";
import { motion, useReducedMotion, useScroll, useTransform } from "motion/react";
import { Check, ChevronRight } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { AppMockup } from "./app-mockup";
import { useHydrated } from "./motion";
import { pill } from "./ui";

const LINE_1 = "Bilimingizni duelda sinang,";
const LINE_2 = "xatodan o‘rganing.";

/** Words rise out of a blur one after another (CSS, so the server HTML is already the final frame). */
function Words({ text, start, className }: { text: string; start: number; className?: string }) {
  return (
    <>
      {text.split(" ").map((w, i) => (
        <span key={i} className={className}>
          <span className="m-word" style={{ animationDelay: `${start + i * 70}ms` }}>
            {w}
          </span>{" "}
        </span>
      ))}
    </>
  );
}

export function Hero() {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const hydrated = useHydrated();
  // The app window lies back and straightens up as the page scrolls.
  // At rest (before any scroll) the window leans back a little; scrolling stands it upright.
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 0.75", "start 0.2"] });
  const rotateX = useTransform(scrollYProgress, [0, 1], [12, 0]);
  const scale = useTransform(scrollYProgress, [0, 1], [0.94, 1]);
  const tilt = hydrated && !reduce;
  const n1 = LINE_1.split(" ").length;

  return (
    <section className="px-4 pb-16 pt-14 sm:px-6 sm:pt-24">
      <div className="mx-auto max-w-5xl text-center">
        <h1 className="m-display text-[42px] font-bold leading-[1.04] text-m-ink sm:text-[64px]">
          <Words text={LINE_1} start={60} />
          <br className="hidden sm:block" />
          <Words text={LINE_2} start={60 + n1 * 70} className="text-m-accent-text" />
        </h1>
        <p className="m-fade-up mx-auto mt-6 max-w-2xl text-[17px] leading-relaxed text-m-muted sm:text-[20px]" style={{ animationDelay: "520ms" }}>
          Matematika, fizika, ona tili va tarix bo‘yicha tengdoshingiz bilan jonli test-duel, har fan uchun reyting va duel’dan keyin
          birgalikdagi tahlil. DTM va milliy sertifikat bo‘yicha, o‘zbek tilida.
        </p>
        <div className="m-fade-up mt-9 flex flex-col items-center justify-center gap-4 sm:flex-row sm:gap-6" style={{ animationDelay: "640ms" }}>
          <Link href="/register" className={pill.primaryLg}>
            Ro‘yxatdan o‘tish
          </Link>
          <Link href="/login" className={pill.link}>
            Hisobim bor — kirish <ChevronRight className="size-4 transition-transform group-hover:translate-x-0.5" />
          </Link>
        </div>
        <div
          className="m-fade-up mt-7 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[14px] text-m-muted"
          style={{ animationDelay: "760ms" }}
        >
          <Link href="/duel/live?subject=math&mode=blitz&rated=0&bot=1" className="group flex items-center gap-1.5 hover:text-m-ink">
            <Check className="size-4 text-m-accent-text" strokeWidth={3} /> Ro‘yxatdan o‘tmasdan bot bilan demo duel
            <ChevronRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
          </Link>
          <span className="flex items-center gap-2 rounded-full bg-m-card px-3 py-1.5 shadow-m">
            <span className="size-2 rounded-full bg-m-accent" />
            4 fan · <strong className="font-semibold text-m-ink">DTM / Milliy sertifikat</strong>
          </span>
        </div>
      </div>

      <div ref={ref} className="mx-auto mt-14 max-w-5xl [perspective:1600px] sm:mt-20">
        {/* The window enters after the headline has landed. */}
        <motion.div
          className="m-screen-in"
          style={{ animationDelay: "780ms", ...(tilt ? { rotateX, scale, transformOrigin: "50% 0%" } : {}) }}
        >
          <AppMockup />
        </motion.div>
      </div>
    </section>
  );
}
