import { ArrowUpRight, BookOpenCheck, GraduationCap, Swords, Trophy, Users, Video } from "lucide-react";
import { Link } from "@/i18n/navigation";

const FEATURES = [
  { icon: Swords, title: "Ochiq matchmaking", text: "Darajasi teng raqib bilan avtomatik juftlash. 25 soniyada odam topilmasa — bot.", href: "/play" },
  { icon: BookOpenCheck, title: "Duel Review", text: "Duel tugagach savollarni raqib bilan birga ko‘rib chiqing, AI xato sababini tushuntiradi.", href: "/play" },
  { icon: Users, title: "Do‘stlar va reyting jadvali", text: "Viloyat, do‘stlar va butun mamlakat bo‘yicha jadval. Do‘stni duelga chaqiring.", href: "/leaderboard" },
  { icon: Video, title: "Study Room", text: "Video, umumiy doska, Pomodoro va guruh testi bitta xonada.", href: "/rooms" },
  { icon: Trophy, title: "Liga va turnirlar", text: "Reyting — mahorat, XP va liga — mehnat. Har hafta yangi liga.", href: "/league" },
  { icon: GraduationCap, title: "O‘qituvchilar uchun", text: "Sinf, topshiriq, sinf turniri va har o‘quvchining zaif mavzulari.", href: "/teacher" },
];

/** Every module as a row that opens it — the platform is browsable without signing up. */
export function Features() {
  return (
    <section id="features" className="mx-auto max-w-6xl scroll-mt-16 px-4 py-20 sm:px-6">
      <h2 className="text-[28px] font-bold tracking-[-0.02em] text-fg sm:text-[32px]">Hamma modul bir-biriga bog‘langan</h2>
      <p className="mt-3 max-w-xl text-[16px] text-fg-muted">Notebook testi duelga, duel raqibi do‘stga, do‘st esa study room’ga aylanadi.</p>

      <div className="mt-10 grid gap-x-3 sm:grid-cols-2">
        {FEATURES.map(({ icon: Icon, title, text, href }) => (
          <Link
            key={title}
            href={href}
            className="group flex items-start gap-4 border-b border-line px-1 py-5 transition-colors hover:bg-elev/60 sm:px-3"
          >
            <span className="grid size-10 shrink-0 place-items-center rounded-md bg-elev ring-1 ring-line dark:ring-0 text-brand-text transition-colors group-hover:bg-brand-tint">
              <Icon className="size-5" />
            </span>
            <span className="min-w-0 flex-1 space-y-1">
              <span className="block text-[16px] font-bold text-fg">{title}</span>
              <span className="block text-[14px] leading-relaxed text-fg-muted">{text}</span>
            </span>
            <ArrowUpRight className="mt-1 size-4 shrink-0 text-fg-faint transition-[color,transform] duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-fg" />
          </Link>
        ))}
      </div>

    </section>
  );
}
