"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

/** Thin horizontal progress bar. */
export function Bar({ value, tone = "brand", className }: { value: number; tone?: "brand" | "ok" | "bad" | "opp" | "info"; className?: string }) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-subtle", className)} role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div
        className={cn(
          "h-full rounded-full transition-[width]",
          tone === "brand" && "bg-brand",
          tone === "ok" && "bg-ok",
          tone === "bad" && "bg-bad",
          tone === "opp" && "bg-opp",
          tone === "info" && "bg-info",
        )}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

export const masteryTone = (v: number) => (v >= 75 ? "ok" : v >= 50 ? "brand" : v >= 30 ? "opp" : "bad") as "ok" | "brand" | "opp" | "bad";

export function CopyButton({ text, label, className }: { text: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
        } catch {
          /* clipboard may be unavailable; still confirm the code */
        }
        setDone(true);
        toast.success(`Nusxalandi: ${text}`);
        setTimeout(() => setDone(false), 1500);
      }}
      className={cn("inline-flex h-8 items-center gap-1.5 rounded-md border border-line bg-subtle px-2.5 text-[13px] font-medium text-fg hover:bg-line", className)}
      aria-label={label ?? "Nusxalash"}
    >
      <span className="tabular font-mono tracking-[0.12em]">{text}</span>
      {done ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5 text-fg-muted" />}
    </button>
  );
}

export function Checkbox({ checked, onChange, label, className }: { checked: boolean; onChange: (v: boolean) => void; label?: React.ReactNode; className?: string }) {
  return (
    <label className={cn("inline-flex cursor-pointer items-start gap-2 text-[13.5px] text-fg", className)}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-[var(--brand)]" />
      {label && <span className="min-w-0">{label}</span>}
    </label>
  );
}

/** Table shell with horizontal scroll inside its Panel. */
export function Table({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className="overflow-x-auto">
      <table className={cn("w-full min-w-[560px] text-[13.5px]", className)}>{children}</table>
    </div>
  );
}

export function Th({ children, className, onClick, active }: { children?: React.ReactNode; className?: string; onClick?: () => void; active?: boolean }) {
  return (
    <th className={cn("px-3 py-2.5 text-left text-[12px] font-semibold text-fg-muted first:pl-4 last:pr-4", className)}>
      {onClick ? (
        <button type="button" onClick={onClick} className={cn("inline-flex items-center gap-1 hover:text-fg", active && "text-fg")}>
          {children}
        </button>
      ) : (
        children
      )}
    </th>
  );
}

export function Td({ children, className }: { children?: React.ReactNode; className?: string }) {
  return <td className={cn("px-3 py-2.5 align-middle first:pl-4 last:pr-4", className)}>{children}</td>;
}

export const textareaCls =
  "min-h-24 w-full rounded-md border border-line-strong bg-canvas px-3 py-2 text-[13.5px] text-fg outline-none transition-colors placeholder:text-fg-faint focus:border-brand focus:ring-2 focus:ring-brand-tint";

export function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "h-7 whitespace-nowrap rounded-full border px-3 text-[12.5px] font-medium transition-colors",
        active ? "border-brand bg-brand-tint text-brand-text" : "border-line bg-subtle text-fg-muted hover:text-fg",
      )}
    >
      {children}
    </button>
  );
}
