"use client";

import { MotionConfig } from "motion/react";
import { ArrowLeft, Swords } from "lucide-react";
import { Link, usePathname } from "@/i18n/navigation";
import { Logo, LogoMark } from "@/components/brand/logo";
import { cn } from "@/lib/utils";
import { MktShell, MktThemeToggle } from "./ui";

/** Shared frame for /login and /register: slim top bar, left-aligned title, one white card. */
export function AuthShell({
  title,
  lead,
  children,
  footer,
}: {
  title: string;
  lead: string;
  children: React.ReactNode;
  footer: React.ReactNode;
}) {
  const pathname = usePathname();
  const onRegister = pathname.startsWith("/register");
  return (
    <MotionConfig reducedMotion="user">
      <MktShell className="flex flex-col">
        <header className="border-b border-m-line">
          <div className="mx-auto flex h-16 max-w-5xl items-center gap-4 px-4 sm:px-6">
            <Link href="/" aria-label="Ilm-Mate — bosh sahifa" className="shrink-0">
              <LogoMark className="size-7 sm:hidden" />
              <Logo className="hidden sm:flex" />
            </Link>
            <Link href="/" className="hidden items-center gap-1.5 text-[14px] text-m-muted hover:text-m-ink sm:flex">
              <ArrowLeft className="size-4" /> Bosh sahifa
            </Link>
            <div className="ml-auto flex items-center gap-2">
              <MktThemeToggle />
              <nav aria-label="Hisob" className="flex shrink-0 rounded-full bg-m-line p-1">
                {[
                  { href: "/login", label: "Kirish", on: !onRegister },
                  { href: "/register", label: "Ro‘yxatdan o‘tish", on: onRegister },
                ].map((t) => (
                  <Link
                    key={t.href}
                    href={t.href}
                    aria-current={t.on ? "page" : undefined}
                    className={cn(
                      "whitespace-nowrap rounded-full px-3 py-1.5 text-[14px] font-semibold transition-colors sm:px-4",
                      t.on ? "bg-m-card text-m-ink shadow-m" : "text-m-muted hover:text-m-ink",
                    )}
                  >
                    {t.label}
                  </Link>
                ))}
              </nav>
            </div>
          </div>
        </header>

        <main className="mx-auto grid w-full max-w-5xl flex-1 items-start gap-12 px-4 py-10 sm:px-6 sm:py-14 lg:grid-cols-[minmax(0,460px)_1fr] lg:gap-16">
          <div>
            <h1 className="m-display m-fade-up text-[34px] font-bold leading-[1.05] text-m-ink sm:text-[42px]">{title}</h1>
            <p className="m-fade-up mt-3 text-[17px] text-m-muted" style={{ animationDelay: "80ms" }}>
              {lead}
            </p>
            <div className="m-screen-in mt-8 rounded-[28px] bg-m-card p-5 shadow-m-lg sm:p-7" style={{ animationDelay: "140ms" }}>
              {children}
            </div>
            <div className="mt-6 text-center text-[15px] text-m-muted">{footer}</div>
          </div>
          <AuthSide />
        </main>

        <p className="py-6 text-center text-[13px] text-m-muted">© 2026 Ilm-Mate · AKHU Hackathon</p>
      </MktShell>
    </MotionConfig>
  );
}

/** Desktop-only companion visual: what waits after sign-in. One tidy column, aligned with the form card. */
function AuthSide() {
  return (
    <div className="hidden lg:block" aria-hidden>
      <div className="mx-auto mt-[118px] flex max-w-[360px] flex-col gap-4">
        <div className="m-drift rounded-3xl bg-m-card p-5 shadow-m-lg" style={{ animationDelay: "-1s" }}>
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 rounded-full bg-m-accent-tint px-2.5 py-1 text-[12px] font-bold text-m-accent-text">
              <Swords className="size-3.5" /> Blitz · Matematika
            </span>
            <span className="rounded-full border border-m-line px-2 py-0.5 text-[11px] font-semibold text-m-muted">Namuna</span>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2">
            {[
              ["Siz", "4", true],
              ["Madina", "3", false],
            ].map(([n, s, me]) => (
              <div key={n as string} className={cn("rounded-2xl p-3", me ? "bg-m-accent-tint" : "bg-m-sunk")}>
                <p className="text-[12px] text-m-muted">{n}</p>
                <p className="tabular m-display text-[30px] font-bold leading-tight text-m-ink">{s}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="m-drift ml-10 rounded-3xl bg-m-card p-5 shadow-m-lg" style={{ animationDelay: "-3s" }}>
          <div className="flex items-baseline justify-between">
            <p className="text-[13px] text-m-muted">Reyting</p>
            <span className="text-[13px] font-bold text-m-accent-text">+14</span>
          </div>
          <p className="tabular m-display mt-1 text-[40px] font-bold leading-none text-m-ink">1400</p>
          <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-m-line">
            <div className="h-full w-[70%] rounded-full bg-m-accent" />
          </div>
        </div>

        <div className="m-drift flex items-center gap-2 self-start rounded-full border border-m-line bg-m-card px-4 py-2.5 text-[14px] font-semibold text-m-ink shadow-m" style={{ animationDelay: "-2s" }}>
          <span className="size-2 rounded-full bg-m-accent" /> Duel Review tayyor
        </div>
      </div>
    </div>
  );
}

/** Auth building blocks. */
export const authInput =
  "h-14 w-full rounded-2xl border border-m-line-strong bg-m-card px-4 text-[16px] text-m-ink outline-none transition-[border-color,box-shadow] placeholder:text-m-faint focus:border-m-accent focus:ring-4 focus:ring-[var(--m-accent-tint)]";

/** Label above, control, then the error (or hint). The control should use `id` and `aria-describedby={`${id}-note`}`. */
export function AuthField({ id, label, hint, error, children }: { id: string; label: string; hint?: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-[14px] font-medium text-m-ink">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-note`} role="alert" className="text-[13px] font-medium text-m-bad">
          {error}
        </p>
      ) : (
        hint && (
          <p id={`${id}-note`} className="text-[13px] text-m-muted">
            {hint}
          </p>
        )
      )}
    </div>
  );
}

export function Divider() {
  return (
    <div className="my-5 flex items-center gap-3 text-[13px] text-m-muted">
      <span className="h-px flex-1 bg-m-line" /> yoki <span className="h-px flex-1 bg-m-line" />
    </div>
  );
}

export function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <path fill="#4285F4" d="M22.5 12.3c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.6c2-1.9 3.2-4.7 3.2-8z" />
      <path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.7c-1 .7-2.2 1-3.7 1-2.8 0-5.2-1.9-6.1-4.5H2.2v2.8A11 11 0 0 0 12 23z" />
      <path fill="#FBBC05" d="M5.9 14.1a6.6 6.6 0 0 1 0-4.2V7.1H2.2a11 11 0 0 0 0 9.8l3.7-2.8z" />
      <path fill="#EA4335" d="M12 5.4c1.6 0 3 .6 4.1 1.6l3.1-3.1A11 11 0 0 0 2.2 7.1l3.7 2.8C6.8 7.3 9.2 5.4 12 5.4z" />
    </svg>
  );
}

export function TelegramIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <circle cx="12" cy="12" r="11" fill="#2AABEE" />
      <path fill="#fff" d="M5.4 11.9 16.9 7.4c.6-.2 1.1.1.9 1l-2 9.2c-.1.7-.6.8-1.1.5l-3-2.2-1.5 1.4c-.2.2-.3.3-.6.3l.2-3.1 5.6-5c.2-.2 0-.3-.4-.1l-6.9 4.3-3-.9c-.6-.2-.6-.6.3-.9z" />
    </svg>
  );
}
