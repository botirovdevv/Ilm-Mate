"use client";

import { Inter_Tight } from "next/font/google";
import { Check, Moon, Sun } from "lucide-react";
import { applyTheme, useTheme } from "@/components/shell/theme-toggle";
import { cn } from "@/lib/utils";
import "./marketing.css";

const display = Inter_Tight({
  variable: "--font-display",
  subsets: ["latin", "latin-ext", "cyrillic"],
  weight: ["600", "700"],
});

/** Wrapper for landing/login/register: marketing tokens, display font, soft background fields. */
export function MktShell({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("mkt relative overflow-x-clip", display.variable, className)}>
      <div className="m-blobs pointer-events-none absolute inset-x-0 top-0 h-[900px]" aria-hidden />
      <div className="relative">{children}</div>
    </div>
  );
}

/** Pill buttons. */
export const pill = {
  primary:
    "inline-flex h-11 items-center justify-center gap-2 rounded-full bg-m-accent px-6 text-[15px] font-semibold text-m-accent-fg transition-[background-color,transform] duration-150 hover:bg-m-accent-hover active:scale-[0.98] [&_svg]:size-4",
  primaryLg:
    "inline-flex h-14 items-center justify-center gap-2 rounded-full bg-m-accent px-8 text-[17px] font-semibold text-m-accent-fg transition-[background-color,transform] duration-150 hover:bg-m-accent-hover active:scale-[0.98] [&_svg]:size-5",
  outline:
    "inline-flex h-14 w-full items-center justify-center gap-3 rounded-full border border-m-line-strong bg-m-card px-6 text-[16px] font-semibold text-m-ink transition-colors hover:bg-m-sunk [&_svg]:size-5",
  link: "group inline-flex items-center gap-1 text-[15px] font-medium text-m-accent-text hover:underline underline-offset-4",
};

/** Section heading: large display type, optional one-line lead. No eyebrow labels. */
export function SectionTitle({ title, lead, align = "center" }: { title: React.ReactNode; lead?: string; align?: "center" | "left" }) {
  return (
    <div className={cn("space-y-4", align === "center" && "mx-auto max-w-3xl text-center")}>
      <h2 className="m-display text-[34px] font-bold leading-[1.05] text-m-ink sm:text-[52px]">{title}</h2>
      {lead && <p className={cn("text-[17px] leading-relaxed text-m-muted sm:text-[19px]", align === "center" && "mx-auto max-w-2xl")}>{lead}</p>}
    </div>
  );
}

export function CheckList({ items }: { items: { strong?: string; text: string }[] }) {
  return (
    <ul className="space-y-3.5">
      {items.map(({ strong, text }) => (
        <li key={text} className="flex gap-3 text-[16px] leading-relaxed text-m-muted">
          <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-m-accent text-m-accent-fg">
            <Check className="size-3" strokeWidth={3.5} />
          </span>
          <span>
            {strong && <strong className="font-semibold text-m-ink">{strong} — </strong>}
            {text}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** True when the site is dark. */
export function useMktDark() {
  return useTheme() === "dark";
}

export function MktThemeToggle({ className }: { className?: string }) {
  const dark = useMktDark();
  return (
    <button
      type="button"
      onClick={() => applyTheme(dark ? "light" : "dark")}
      aria-label={dark ? "Yorug‘ mavzu" : "Qorong‘i mavzu"}
      className={cn("grid size-10 place-items-center rounded-full text-m-muted transition-colors hover:bg-m-sunk hover:text-m-ink", className)}
    >
      {dark ? <Sun className="size-[18px]" /> : <Moon className="size-[18px]" />}
    </button>
  );
}
