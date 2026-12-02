import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { Logo } from "@/components/brand/logo";
import { MktShell } from "@/components/marketing/ui";

/** Public privacy policy (linked from the login page and Google's consent screen). Keep it true to what the backend stores. */
const COPY = {
  uz: {
    title: "Maxfiylik siyosati",
    updated: "Yangilangan: 2026-yil 2-dekabr",
    sections: [
      ["Biz haqimizda", "Ilm-Mate — AKHU Hackathon uchun yaratilgan bilim duellari ilovasi."],
      ["Kirishda oladigan ma’lumotlarimiz", "Google: ism, email va Google hisob identifikatori. Telegram: ism va Telegram identifikatori. Email bilan kirish: ism, email va parolning xeshi (parolning o‘zi saqlanmaydi). Telefon orqali kirish yoqilgan bo‘lsa: telefon raqami va kod so‘ralgan IP manzil. Google hisobingizdagi boshqa ma’lumotlarni (pochta, fayllar, kontaktlar) so‘ramaymiz."],
      ["Ilovada saqlanadigan ma’lumotlar", "Profil, duellar va javoblar, reyting, do‘stlar, xabarlar, izohlar, sinf va turnirlardagi ishtirok, shuningdek daftarlarga yuklagan fayllaringiz. Foydalanuvchi nomi, reyting va duel natijalari boshqa foydalanuvchilarga ko‘rinishi mumkin."],
      ["Nima uchun ishlatamiz", "Hisobingizga kirish, o‘yin va reytingni yuritish, xatlar (tasdiqlash, parolni tiklash) yuborish hamda qoidabuzarlikning oldini olish uchun. Ma’lumotlaringizni sotmaymiz va reklama uchun ishlatmaymiz."],
      ["Uchinchi tomon xizmatlari", "Vercel (sayt), Oracle Cloud (server va baza), Cloudflare (tarmoq), Resend (xatlar), Google va Telegram (kirish), OpenAI (AI funksiyalari: savollaringiz, duel tahlili va daftar matnlari javob tayyorlash uchun yuborilishi mumkin)."],
      ["Brauzeringizda", "Kirish tokeni, til va mavzu kabi sozlamalar brauzeringizda saqlanadi. Reklama cookie’lari yo‘q."],
      ["Saqlash va o‘chirish", "Ma’lumotlar hisobingiz mavjud bo‘lguncha saqlanadi. Hisob va ma’lumotlarni o‘chirishni so‘rash uchun Google kirish oynasida ko‘rsatilgan yordam emailiga yozing. Zaxira nusxalari bir necha hafta ichida yangilanadi."],
      ["Yosh foydalanuvchilar", "13 yoshdan kichiklar ilovadan faqat ota-onasining roziligi bilan foydalanishi mumkin."],
    ],
    home: "Bosh sahifa",
  },
  en: {
    title: "Privacy policy",
    updated: "Updated: December 2, 2026",
    sections: [
      ["About", "Ilm-Mate is a knowledge-duel app built for the AKHU Hackathon."],
      ["What we receive when you sign in", "Google: your name, email and Google account ID. Telegram: your name and Telegram ID. Email sign-in: your name, email and a hash of your password (never the password itself). Phone sign-in, if enabled: your phone number and the IP address that requested the code. We do not request anything else from your Google account, such as mail, files or contacts."],
      ["What the app stores", "Your profile, duels and answers, ratings, friends, messages, comments, class and tournament activity, and files you upload to notebooks. Your username, ratings and duel results may be visible to other users."],
      ["How we use it", "To sign you in, run games and ratings, send account emails (verification, password reset) and prevent abuse. We do not sell your data or use it for advertising."],
      ["Services we rely on", "Vercel (website), Oracle Cloud (server and database), Cloudflare (network), Resend (email), Google and Telegram (sign-in), and OpenAI (AI features: your questions, duel reviews and notebook text may be sent to prepare an answer)."],
      ["In your browser", "Your sign-in token and settings such as language and theme are kept in your browser. There are no advertising cookies."],
      ["Retention and deletion", "Data is kept while your account exists. To ask for your account and data to be deleted, write to the support email shown on the Google sign-in screen. Backups are replaced within several weeks."],
      ["Young users", "Children under 13 may use the app only with a parent’s consent."],
    ],
    home: "Home",
  },
} as const;

const copyFor = (locale: string) => (locale === "uz" ? COPY.uz : COPY.en);

export async function generateMetadata({ params }: PageProps<"/[locale]/privacy">): Promise<Metadata> {
  return { title: `${copyFor((await params).locale).title} — Ilm-Mate` };
}

export default async function PrivacyPage({ params }: PageProps<"/[locale]/privacy">) {
  const { locale } = await params;
  setRequestLocale(locale);
  const c = copyFor(locale);
  return (
    <MktShell>
      <main className="mx-auto max-w-2xl px-4 py-10 sm:px-6 sm:py-14">
        <Link href="/" aria-label={c.home} className="inline-block">
          <Logo />
        </Link>
        <h1 className="m-display mt-10 text-[34px] font-bold leading-[1.05] text-m-ink sm:text-[42px]">{c.title}</h1>
        <p className="mt-3 text-[14px] text-m-muted">{c.updated}</p>
        {c.sections.map(([heading, body]) => (
          <section key={heading} className="mt-8">
            <h2 className="text-[19px] font-bold text-m-ink">{heading}</h2>
            <p className="mt-2 text-[16px] leading-relaxed text-m-muted">{body}</p>
          </section>
        ))}
      </main>
    </MktShell>
  );
}
