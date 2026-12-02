"use client";

import { useEffect, useRef, useState } from "react";
import { MoreHorizontal, Search, type LucideIcon } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

export type MenuItem = {
  label: string;
  icon: LucideIcon;
  onClick?: () => void;
  href?: string;
  danger?: boolean;
};

/** chess.com-style "…" overflow menu for list rows. */
export function RowMenu({ items, label = "Ko‘proq", icon: Icon = MoreHorizontal, className, up, alignLeft }: { items: MenuItem[]; label?: string; icon?: LucideIcon; className?: string; up?: boolean; alignLeft?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | TouchEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("touchstart", close);
    window.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("touchstart", close);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div ref={ref} className={cn("relative shrink-0", className)}>
      <button
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="grid size-11 place-items-center rounded-md text-fg-muted transition-colors hover:bg-hover hover:text-fg"
      >
        <Icon className="size-5" />
      </button>
      {open && (
        <div
          role="menu"
          className={cn(
            "absolute z-40 min-w-[200px] overflow-hidden rounded-lg border border-line bg-elev py-1 shadow-[0_12px_32px_rgba(0,0,0,.14)] dark:border-transparent dark:bg-subtle dark:shadow-[0_12px_32px_rgba(0,0,0,.45)]",
            up ? "bottom-full mb-1" : "top-full mt-1",
            alignLeft ? "left-0" : "right-0",
          )}
        >
          {items.map(({ label: l, icon: I, onClick, href, danger }) => {
            const cls = cn(
              "flex h-11 w-full items-center gap-3 px-4 text-left text-[15px] font-semibold transition-colors hover:bg-hover",
              danger ? "text-bad" : "text-fg",
            );
            const inner = (
              <>
                <I className="size-5 shrink-0" /> {l}
              </>
            );
            return href ? (
              <Link key={l} role="menuitem" href={href} className={cls} onClick={() => setOpen(false)}>
                {inner}
              </Link>
            ) : (
              <button
                key={l}
                role="menuitem"
                type="button"
                className={cls}
                onClick={() => {
                  setOpen(false);
                  onClick?.();
                }}
              >
                {inner}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Big search row (chess.com friends search). */
export function SearchField({ value, onChange, placeholder, className }: { value: string; onChange: (v: string) => void; placeholder: string; className?: string }) {
  return (
    <label className={cn("relative block", className)}>
      <Search className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-fg-faint" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-12 w-full rounded-lg bg-elev pl-11 pr-4 text-[16px] font-semibold text-fg outline-none placeholder:font-normal placeholder:text-fg-faint focus:ring-2 focus:ring-brand"
      />
    </label>
  );
}

/** Uniform page title row: bold title + at most one action. */
export function TitleRow({ title, action, className }: { title: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-h-11 items-center justify-between gap-3", className)}>
      <h1 className="text-[22px] font-bold leading-tight text-fg sm:text-[24px]">{title}</h1>
      {action}
    </div>
  );
}

/** One-line empty state + one green action. */
export function EmptyLine({ text, action }: { text: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-4 px-4 py-10 text-center">
      <p className="text-[15px] font-semibold text-fg-muted">{text}</p>
      {action}
    </div>
  );
}
