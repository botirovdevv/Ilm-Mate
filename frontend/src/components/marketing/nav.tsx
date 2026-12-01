"use client";

import { useState } from "react";
import { Menu, X } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Logo } from "@/components/brand/logo";
import { cn } from "@/lib/utils";
import { MktThemeToggle, pill } from "./ui";

const LINKS = [
  { href: "#why", label: "Imkoniyatlar" },
  { href: "#how", label: "Qanday ishlaydi" },
  { href: "#faq", label: "Savollar" },
];

/** Floating pill navigation. */
export function MktNav() {
  const [open, setOpen] = useState(false);
  return (
    <header className="sticky top-3 z-40 px-3 sm:top-4 sm:px-6">
      <nav
        aria-label="Asosiy"
        className="mx-auto flex h-14 max-w-5xl items-center gap-2 rounded-2xl border border-m-line bg-[var(--m-nav)] pl-4 pr-2 shadow-m backdrop-blur-xl sm:pl-5"
      >
        <Link href="/" aria-label="Ilm-Mate — bosh sahifa" className="shrink-0">
          <Logo />
        </Link>
        <div className="mx-auto hidden items-center gap-1 md:flex">
          {LINKS.map((l) => (
            <a key={l.href} href={l.href} className="rounded-full px-3.5 py-2 text-[14px] font-medium text-m-muted transition-colors hover:text-m-ink">
              {l.label}
            </a>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-1 md:ml-0">
          <MktThemeToggle />
          <Link href="/login" className="hidden rounded-full px-3.5 py-2 text-[14px] font-semibold text-m-ink hover:bg-m-sunk sm:block">
            Kirish
          </Link>
          <Link href="/register" className={cn(pill.primary, "h-10 px-5 text-[14px]")}>
            Boshlash
          </Link>
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-label={open ? "Menyuni yopish" : "Menyu"}
            className="grid size-10 place-items-center rounded-full text-m-ink hover:bg-m-sunk md:hidden"
          >
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
      </nav>
      {open && (
        <div className="m-pop mx-auto mt-2 max-w-5xl rounded-2xl border border-m-line bg-m-card p-2 shadow-m md:hidden">
          {LINKS.map((l) => (
            <a
              key={l.href}
              href={l.href}
              onClick={() => setOpen(false)}
              className="flex h-12 items-center rounded-xl px-4 text-[16px] font-medium text-m-ink hover:bg-m-sunk"
            >
              {l.label}
            </a>
          ))}
          <Link href="/login" className="flex h-12 items-center rounded-xl px-4 text-[16px] font-semibold text-m-ink hover:bg-m-sunk">
            Kirish
          </Link>
        </div>
      )}
    </header>
  );
}
