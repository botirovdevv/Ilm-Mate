"use client";

import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { ArrowRight, BookOpenCheck, Check, GraduationCap, NotebookPen, Swords, Trophy, Video, X } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Logo } from "@/components/brand/logo";
import { pressKey } from "@/components/game/press-key";
import { MathText } from "@/components/game/math-text";
import { ThemeToggle } from "@/components/shell/theme-toggle";
import { cn } from "@/lib/utils";

/** Live-looking duel panel: the product's mechanism, shown rather than described. */
function DuelDemo() {
  const [t, setT] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setT((x) => (x + 1) % 12), 900);
    return () => clearInterval(id);
  }, []);
  const picked = t >= 4;
  const revealed = t >= 7;
  const secs = Math.max(0, 41 - t * 3);
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-elev shadow-[0_24px_64px_rgba(0,0,0,.25)]">
      <div className="flex items-center gap-3 border-b border-line px-4 py-3">
        <span className="grid size-7 place-items-center rounded-full bg-[#3f8a24] text-[12px] font-semibold text-white">A</span>
        <div className="min-w-0 flex-1 text-[13px]">
          <p className="text-fg">Aziz</p>
          <p className="tabular text-fg-muted">1386</p>
        </div>
        <span className="tabular text-[22px] font-semibold text-fg">
          {revealed ? 3 : 2} <span className="text-line-strong">:</span> 2
        </span>
        <div className="min-w-0 flex-1 text-right text-[13px]">
          <p className="text-fg">Madina</p>
          <p className="tabular text-fg-muted">1402</p>
        </div>
        <span className="grid size-7 place-items-center rounded-full bg-[#9b6bf2] text-[12px] font-semibold text-white">M</span>
      </div>
      <div className="flex items-center gap-3 px-4 pt-3">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-subtle">
          <motion.div className="h-full rounded-full bg-fg" animate={{ width: `${(secs / 60) * 100}%` }} transition={{ duration: 0.9, ease: "linear" }} />
        </div>
        <span className="tabular w-8 text-right text-[13px] font-semibold text-fg">{secs}s</span>
      </div>
      <div className="space-y-3 px-4 py-4">
        <p className="text-[12px] text-fg-muted">Kvadrat tenglamalar · 5 / 7</p>
        <MathText className="text-[16px] font-medium text-fg">{"$x^2 - 5x + 6 = 0$ tenglama ildizlari yig‘indisi?"}</MathText>
        {["$-5$", "$5$", "$6$", "$-6$"].map((o, i) => {
          const isPick = picked && i === 1;
          const correct = revealed && i === 1;
          return (
            <div
              key={o}
              className={cn(
                "flex items-center gap-3 rounded-md border px-3 py-2 text-[14px] transition-colors duration-300",
                correct ? "border-ok bg-ok-tint" : isPick ? "border-brand bg-brand-tint" : "border-line",
              )}
            >
              <span className={cn("grid size-5 place-items-center rounded text-[11px] font-semibold", correct ? "bg-ok text-white" : isPick ? "bg-brand text-brand-fg" : "bg-subtle text-fg-muted")}>
                {correct ? <Check className="size-3" strokeWidth={3} /> : String.fromCharCode(65 + i)}
              </span>
              <MathText className="flex-1 text-fg">{o}</MathText>
              {revealed && i === 0 && <span className="grid size-5 place-items-center rounded-full bg-[#9b6bf2] text-[10px] font-semibold text-white">M</span>}
            </div>
          );
        })}
      </div>
      <div className={cn("flex items-center gap-2 border-t border-line px-4 py-3 text-[13px] transition-colors", revealed ? "bg-ok-tint" : "")}>
        {revealed ? (
          <>
            <Check className="size-4 text-ok" /> <span className="font-medium text-ok">To‘g‘ri</span>
            <span className="text-fg-muted">· Madina: xato</span>
          </>
        ) : (
          <span className="text-fg-muted">{picked ? "Raqib javobini kutyapmiz…" : "Variantni tanlang"}</span>
        )}
      </div>
    </div>
  );
}

const FEATURES = [
  { icon: Swords, title: "Ochiq matchmaking", text: "Barcha fanlar bo‘yicha darajasi teng raqib bilan avtomatik juftlash. Har fan va rejim uchun alohida Glicko-2 reyting." },
  { icon: BookOpenCheck, title: "Duel Review", text: "Duel tugagach ikkala o‘quvchi savollarni birga tahlil qiladi: kim nimani tanladi, AI xatoning sababini tushuntiradi." },
  { icon: NotebookPen, title: "O‘z manbangdan duel", text: "PDF yoki konspekt yuklang — AI test yasaydi, uni do‘stingizga duel qilib yuborasiz." },
  { icon: Video, title: "Study Room", text: "Video, umumiy doska, Pomodoro va Kahoot uslubidagi guruh testi bitta xonada." },
  { icon: Trophy, title: "Liga va turnirlar", text: "Reyting — mahorat, XP va liga — mehnat. Zaif o‘quvchi ham mehnati bilan yuqoriga chiqadi." },
  { icon: GraduationCap, title: "O‘qituvchilar uchun", text: "Sinf, topshiriq, sinf ichki turnir va har o‘quvchining zaif mavzulari bo‘yicha analitika." },
];

export default function LandingPage() {
  return (
    <div className="min-h-dvh bg-canvas">
      <header className="sticky top-0 z-30 border-b border-line bg-canvas/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-4 sm:px-6">
          <Logo />
          <nav className="hidden items-center gap-5 text-[13.5px] text-fg-muted md:flex">
            <a href="#how" className="hover:text-fg">Qanday ishlaydi</a>
            <a href="#features" className="hover:text-fg">Imkoniyatlar</a>
            <a href="#teachers" className="hover:text-fg">O‘qituvchilarga</a>
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <ThemeToggle />
            <Link href="/login" className={pressKey({ tone: "ghost", size: "sm" })}>
              Kirish
            </Link>
            <Link href="/login" className={pressKey({ tone: "primary", size: "sm" })}>
              Boshlash
            </Link>
          </div>
        </div>
      </header>

      <section className="mx-auto grid max-w-6xl items-center gap-12 px-4 pb-20 pt-14 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:pt-24">
        <div className="space-y-7">
          <h1 className="text-[40px] font-semibold leading-[1.05] tracking-[-0.03em] text-fg sm:text-[56px]">
            Bilimingizni duelda sinang.
            <span className="block text-fg-muted">Xatoni birga tahlil qiling.</span>
          </h1>
          <p className="max-w-lg text-[16px] leading-relaxed text-fg-muted">
            Ilm-Mate — istalgan fan bo‘yicha tengdoshingiz bilan jonli test-duel, har fan uchun reyting va duel’dan keyin birgalikdagi tahlil. O‘zbek tilida, DTM va milliy sertifikat bilan.
          </p>
          <div className="flex flex-wrap gap-2">
            <Link href="/duel/live?subject=math&mode=blitz&rated=0&bot=1" className={pressKey({ tone: "primary", size: "xl" })}>
              <Swords /> Demo duel (bot bilan)
            </Link>
            <Link href="/home" className={pressKey({ tone: "plain", size: "xl" })}>
              Platformani ko‘rish <ArrowRight />
            </Link>
          </div>
          <p className="text-[13px] text-fg-faint">Ro‘yxatdan o‘tmasdan 1 ta demo duel. 2 daqiqada birinchi natija.</p>
        </div>
        <DuelDemo />
      </section>

      <section id="how" className="border-t border-line bg-elev/40">
        <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <h2 className="text-[28px] font-semibold tracking-[-0.02em] text-fg">Bir duel — uch qadam</h2>
          <div className="mt-10 grid gap-px overflow-hidden rounded-xl border border-line bg-line md:grid-cols-3">
            <div className="space-y-4 bg-canvas p-6">
              <p className="tabular text-[12px] text-fg-faint">1 · Duel</p>
              <p className="text-[17px] font-semibold text-fg">7 savol, bir vaqtda</p>
              <p className="text-[14px] text-fg-muted">Ikkalangizga bir xil savollar, bir xil tartibda. Taymer serverda — adolatli.</p>
              <div className="flex gap-1">
                {[1, 1, 0, 1, 1, 0, 1].map((ok, i) => (
                  <span key={i} className={cn("grid size-7 place-items-center rounded", ok ? "bg-ok-tint text-ok" : "bg-bad-tint text-bad")}>
                    {ok ? <Check className="size-3.5" strokeWidth={3} /> : <X className="size-3.5" strokeWidth={3} />}
                  </span>
                ))}
              </div>
            </div>
            <div className="space-y-4 bg-canvas p-6">
              <p className="tabular text-[12px] text-fg-faint">2 · Review</p>
              <p className="text-[17px] font-semibold text-fg">Xato — darsga aylanadi</p>
              <p className="text-[14px] text-fg-muted">«Asosiy lahza» savollar, raqib tanlovi va AI tushuntirishi bitta sahifada.</p>
              <div className="rounded-md border border-brand/40 bg-brand-tint px-3 py-2 text-[13px] text-fg">
                Siz yig‘indini ko‘paytma ($c/a$) bilan adashtirdingiz. Viyet: $x_1 + x_2 = -b/a$.
              </div>
            </div>
            <div className="space-y-4 bg-canvas p-6">
              <p className="tabular text-[12px] text-fg-faint">3 · Reyting</p>
              <p className="text-[17px] font-semibold text-fg">Mahorat raqamda</p>
              <p className="text-[14px] text-fg-muted">Har fan va rejim uchun alohida reyting. Kuchliroq raqibni yutsangiz — ko‘proq ball.</p>
              <p className="tabular text-[34px] font-semibold tracking-[-0.02em] text-fg">
                1400 <span className="text-[18px] text-ok">+14</span>
              </p>
            </div>
          </div>
        </div>
      </section>

      <section id="features" className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <h2 className="text-[28px] font-semibold tracking-[-0.02em] text-fg">Hamma modul bog‘langan</h2>
        <p className="mt-2 max-w-2xl text-[15px] text-fg-muted">Notebook testi duelga, duel raqibi do‘stga, do‘st esa study room’ga aylanadi.</p>
        <div className="mt-10 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, text }) => (
            <div key={title} className="space-y-2">
              <Icon className="size-5 text-brand-text" />
              <p className="text-[15px] font-semibold text-fg">{title}</p>
              <p className="text-[14px] leading-relaxed text-fg-muted">{text}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="teachers" className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-col items-start gap-6 px-4 py-16 sm:px-6 md:flex-row md:items-center md:justify-between">
          <div className="space-y-2">
            <h2 className="text-[24px] font-semibold tracking-[-0.02em] text-fg">O‘quv markazlari va maktablar uchun</h2>
            <p className="max-w-xl text-[14.5px] text-fg-muted">Sinf yarating, 6 xonali kod bilan o‘quvchilarni qo‘shing, topshiriq bering va sinf turnirini bir tugma bilan boshlang.</p>
          </div>
          <Link href="/teacher" className={pressKey({ tone: "plain", size: "lg" })}>
            O‘qituvchi paneli <ArrowRight />
          </Link>
        </div>
      </section>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-8 text-[13px] text-fg-faint sm:px-6">
          <Logo />
          <span>AKHU Hackathon · League 2 · EdTech</span>
        </div>
      </footer>
    </div>
  );
}
