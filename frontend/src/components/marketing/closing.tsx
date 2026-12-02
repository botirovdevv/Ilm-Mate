import { ArrowUp, ChevronDown, ChevronRight } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Logo } from "@/components/brand/logo";
import { pill, SectionTitle } from "./ui";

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

/** Native <details>: works without JS and with the keyboard. */
export function Faq() {
  return (
    <section id="faq" className="scroll-mt-24 px-4 py-24 sm:px-6 sm:py-32">
      <SectionTitle title="Ko‘p beriladigan savollar." />
      <div className="mx-auto mt-12 max-w-3xl overflow-hidden rounded-3xl bg-m-card shadow-m">
        {QA.map(({ q, a }, i) => (
          <details key={q} open={i === 0} className="group border-b border-m-line last:border-b-0">
            <summary className="flex min-h-16 cursor-pointer list-none items-center gap-4 px-6 py-4 text-[17px] font-semibold text-m-ink transition-colors hover:bg-m-sunk [&::-webkit-details-marker]:hidden">
              <span className="flex-1">{q}</span>
              <ChevronDown className="size-5 shrink-0 text-m-muted transition-transform duration-300 group-open:rotate-180" />
            </summary>
            <p className="px-6 pb-6 text-[16px] leading-relaxed text-m-muted">{a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

export function FinalCta() {
  return (
    <section className="px-4 pb-28 pt-8 sm:px-6">
      <div className="mx-auto max-w-3xl space-y-6 text-center">
        <h2 className="m-display text-[38px] font-bold leading-[1.04] text-m-ink sm:text-[60px]">Birinchi duelingizni bugun o‘ynang.</h2>
        <p className="text-[17px] text-m-muted sm:text-[19px]">Hisob yarating, maqsadingizni tanlang va birinchi natijangizni oling.</p>
        <div className="flex flex-col items-center justify-center gap-4 pt-2 sm:flex-row sm:gap-6">
          <Link href="/register" className={pill.primaryLg}>
            Ro‘yxatdan o‘tish
          </Link>
          <Link href="/duel/live?subject=math&mode=blitz&rated=0&bot=1" className={pill.link}>
            Avval bot bilan sinab ko‘rish <ChevronRight className="size-4 transition-transform group-hover:translate-x-0.5" />
          </Link>
        </div>
      </div>
    </section>
  );
}

const COLS = [
  {
    title: "Platforma",
    links: [
      ["Imkoniyatlar", "#why"],
      ["Qanday ishlaydi", "#how"],
      ["Savollar", "#faq"],
    ],
  },
  {
    title: "O‘rganish",
    links: [
      ["Duel", "/play"],
      ["Mashq", "/practice"],
      ["Notebook", "/notebooks"],
      ["Study Room", "/rooms"],
    ],
  },
  {
    title: "Raqobat",
    links: [
      ["Reyting jadvali", "/leaderboard"],
      ["Liga", "/league"],
      ["Turnirlar", "/tournaments"],
    ],
  },
  {
    title: "Hisob",
    links: [
      ["Kirish", "/login"],
      ["Ro‘yxatdan o‘tish", "/register"],
      ["O‘qituvchilar uchun", "/teacher"],
    ],
  },
];

export function Footer() {
  return (
    <footer className="border-t border-m-line bg-m-card px-4 sm:px-6">
      <div className="mx-auto grid max-w-5xl grid-cols-2 gap-x-6 gap-y-10 py-14 md:grid-cols-[1.4fr_repeat(4,1fr)]">
        <div className="col-span-2 space-y-3 md:col-span-1">
          <Logo />
          <p className="max-w-xs text-[14px] leading-relaxed text-m-muted">DTM fanlari bo‘yicha jonli duel, reyting va birgalikdagi tahlil.</p>
        </div>
        {COLS.map((c) => (
          <div key={c.title}>
            <p className="text-[14px] font-semibold text-m-ink">{c.title}</p>
            <ul className="mt-3 space-y-2.5">
              {c.links.map(([label, href]) => (
                <li key={label}>
                  {href.startsWith("#") ? (
                    <a href={href} className="text-[14px] text-m-muted hover:text-m-ink">
                      {label}
                    </a>
                  ) : (
                    <Link href={href} className="text-[14px] text-m-muted hover:text-m-ink">
                      {label}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 border-t border-m-line py-6 text-[13px] text-m-muted">
        <span>© 2026 Ilm-Mate · AKHU Hackathon</span>
        <Link href="/privacy" className="hover:text-m-ink">
          Maxfiylik siyosati
        </Link>
        <a href="#top" className="flex items-center gap-1.5 hover:text-m-ink">
          Yuqoriga <ArrowUp className="size-3.5" />
        </a>
      </div>
    </footer>
  );
}
