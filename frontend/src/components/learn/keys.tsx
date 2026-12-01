"use client";

import { ArrowLeft, ChevronDown } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { pressKey } from "@/components/game/press-key";
import { cn } from "@/lib/utils";

type Icon = React.ComponentType<{ className?: string; style?: React.CSSProperties }>;

/** chess.com-style stacked grey key: icon + bold label (+ optional count on the right). */
export function RowKey({
  icon: I,
  color,
  label,
  count,
  href,
  onClick,
  className,
}: {
  icon: Icon;
  color: string;
  label: string;
  count?: React.ReactNode;
  href?: string;
  onClick?: () => void;
  className?: string;
}) {
  const cls = cn(pressKey({ tone: "plain", size: "lg", block: true }), "h-14 justify-start gap-3 px-5 text-[17px] font-bold", className);
  const inner = (
    <>
      <I className="!size-6" style={{ color }} />
      <span className="min-w-0 flex-1 truncate text-left">{label}</span>
      {count !== undefined && count !== null && count !== 0 && (
        <span className="tabular rounded-md bg-black/25 px-2 py-0.5 text-[14px] font-bold text-fg">{count}</span>
      )}
    </>
  );
  return href ? (
    <Link href={href} className={cls}>{inner}</Link>
  ) : (
    <button type="button" onClick={onClick} className={cls}>{inner}</button>
  );
}

/** Big grey select that looks like a key (chess.com time-control picker). */
export function BigSelect({
  icon,
  value,
  onChange,
  options,
  label,
}: {
  icon?: React.ReactNode;
  value: string;
  onChange: (v: string) => void;
  options: [string, string][];
  label: string;
}) {
  return (
    <label className="relative flex h-14 items-center justify-center gap-2.5 rounded-md bg-key px-10 text-[17px] font-bold text-fg shadow-[0_3px_0_var(--key-lip)]">
      {icon}
      <span className="truncate">{options.find(([v]) => v === value)?.[1]}</span>
      <ChevronDown className="absolute right-4 size-5 text-fg-muted" />
      <select value={value} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0" aria-label={label}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>{l}</option>
        ))}
      </select>
    </label>
  );
}

/** Row of equal chunky toggle keys (Blitz / Bullet / Rapid style). */
export function ChoiceKeys<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: React.ReactNode }[] }) {
  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "flex h-12 min-w-0 items-center justify-center gap-1.5 truncate rounded-md bg-key px-2 text-[14px] font-bold text-fg shadow-[0_3px_0_var(--key-lip)]",
            value === o.value && "ring-2 ring-brand",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Small back link above a flow. */
export function BackLink({ href, onClick, label }: { href?: string; onClick?: () => void; label: string }) {
  const cls = "mb-3 inline-flex h-10 items-center gap-1.5 text-[14px] font-semibold text-fg-muted hover:text-fg";
  return href ? (
    <Link href={href} className={cls}><ArrowLeft className="size-4" /> {label}</Link>
  ) : (
    <button type="button" onClick={onClick} className={cls}><ArrowLeft className="size-4" /> {label}</button>
  );
}

/** Borderless chess.com card. */
export function Card({ className, children }: { className?: string; children: React.ReactNode }) {
  return <section className={cn("rounded-lg bg-elev p-4 sm:p-5", className)}>{children}</section>;
}
