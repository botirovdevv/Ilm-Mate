import { ChevronDown, Swords } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { pressKey } from "@/components/game/press-key";

const QA = [
  {
    q: "Reyting qanday hisoblanadi?",
    a: "Glicko-2 tizimi bilan, xuddi shaxmatdagidek. Hamma 1200 dan boshlaydi. Natija raqibning reytingiga bog‘liq: kuchliroq raqibni yutsangiz ko‘proq ball olasiz. Har fan va har rejim uchun reyting alohida.",
  },
  {
    q: "Bot bilan o‘ynasam reytingim o‘zgaradimi?",
    a: "Yo‘q. Bot bilan duellar har doim reytingsiz — ular mashq va tanishuv uchun. Reyting faqat odamga qarshi reytingli duelda o‘zgaradi. XP esa ikkalasida ham beriladi.",
  },
  {
    q: "Qaysi fanlar bor?",
    a: "Hozir Matematika, Fizika, Ona tili va O‘zbekiston tarixi — DTM va milliy sertifikat dasturi asosida. O‘z PDF yoki konspektingizdan esa istalgan mavzuda test yasash mumkin.",
  },
  {
    q: "Telefonda ishlaydimi?",
    a: "Ha. Ilm-Mate avvalo telefon uchun qurilgan va sekin internetda ham ishlaydi. Ilova o‘rnatish shart emas — brauzerda ochiladi.",
  },
  {
    q: "Javobni ko‘chirib bo‘lmaydimi?",
    a: "Taymer va ball serverda hisoblanadi, to‘g‘ri javob esa savol yopilgandan keyingina yuboriladi. Duel paytida boshqa oynaga o‘tishlar qayd etiladi.",
  },
];

/** Native <details>: works without JS, keyboard-accessible by default. */
export function Faq() {
  return (
    <section id="faq" className="mx-auto max-w-3xl scroll-mt-16 px-4 py-20 sm:px-6">
      <h2 className="text-[28px] font-bold tracking-[-0.02em] text-fg sm:text-[32px]">Ko‘p beriladigan savollar</h2>
      <div className="mt-8 overflow-hidden rounded-lg bg-elev ring-1 ring-line dark:ring-0">
        {QA.map(({ q, a }) => (
          <details key={q} className="group border-b border-line last:border-b-0">
            <summary className="flex min-h-14 cursor-pointer list-none items-center gap-4 px-5 py-4 text-[16px] font-bold text-fg transition-colors hover:bg-subtle [&::-webkit-details-marker]:hidden">
              <span className="flex-1">{q}</span>
              <ChevronDown className="size-5 shrink-0 text-fg-muted transition-transform duration-200 group-open:rotate-180" />
            </summary>
            <p className="px-5 pb-5 text-[15px] leading-relaxed text-fg-muted">{a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

export function FinalCta() {
  return (
    <section className="border-t border-line bg-elev/40">
      <div className="mx-auto flex max-w-6xl flex-col items-center gap-6 px-4 py-20 text-center sm:px-6">
        <h2 className="max-w-2xl text-balance text-[32px] font-bold leading-[1.1] tracking-[-0.02em] text-fg sm:text-[44px]">
          {"Birinchi duel —\u00a0bir\u00a0bosishda"}
        </h2>
        <p className="text-[16px] text-fg-muted">Ro‘yxatdan o‘tmasdan, bot bilan.</p>
        <Link
          href="/duel/live?subject=math&mode=blitz&rated=0&bot=1"
          className={pressKey({ tone: "primary", size: "xl", className: "h-16 w-full max-w-sm text-[20px]" })}
        >
          <Swords /> Duelni boshlash
        </Link>
      </div>
    </section>
  );
}
