"use client";

import { useEffect } from "react";
import { X } from "lucide-react";
import { SUBJECT_TREE } from "@/mocks/db/content";
import { cn } from "@/lib/utils";
import { Dropdown, optionsFromChildren } from "./dropdown";

export { Dropdown, type DropdownOption } from "./dropdown";

/** Bordered surface used for lists, tables and panels. */
export function Panel({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("overflow-hidden rounded-lg border border-line bg-elev", className)} {...rest}>
      {children}
    </div>
  );
}

export function SectionTitle({ title, action, className }: { title: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("mb-2.5 flex items-center justify-between gap-3", className)}>
      <h2 className="text-[13.5px] font-semibold text-fg">{title}</h2>
      {action}
    </div>
  );
}

/** Linear-style segmented tabs. */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className,
  size = "md",
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: React.ReactNode; count?: number }[];
  className?: string;
  size?: "sm" | "md";
}) {
  return (
    <div role="tablist" className={cn("inline-flex rounded-md border border-line bg-subtle p-0.5", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "inline-flex items-center gap-1.5 whitespace-nowrap rounded-[5px] font-medium transition-colors",
            size === "sm" ? "h-7 px-2.5 text-[12.5px]" : "h-8 px-3 text-[13px]",
            value === o.value ? "bg-elev text-fg shadow-[0_1px_2px_rgba(0,0,0,.12)]" : "text-fg-muted hover:text-fg",
          )}
        >
          {o.label}
          {o.count !== undefined && <span className="tabular text-[11.5px] text-fg-faint">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** Underline tabs for page sections. */
export function Tabs<T extends string>({
  value,
  onChange,
  options,
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: React.ReactNode; count?: number }[];
  className?: string;
}) {
  return (
    <div role="tablist" className={cn("flex gap-5 overflow-x-auto border-b border-line", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "-mb-px flex h-10 items-center gap-1.5 whitespace-nowrap border-b-2 text-[13.5px] transition-colors",
            value === o.value ? "border-fg font-medium text-fg" : "border-transparent text-fg-muted hover:text-fg",
          )}
        >
          {o.label}
          {o.count !== undefined && (
            <span className="tabular rounded bg-subtle px-1.5 text-[11.5px] text-fg-muted">{o.count}</span>
          )}
        </button>
      ))}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  width = "max-w-md",
}: {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-3 sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal
        className={cn("w-full rounded-xl border border-line bg-elev shadow-[0_16px_48px_rgba(0,0,0,.35)]", width)}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="text-[15px] font-semibold text-fg">{title}</h2>
          <button onClick={onClose} aria-label="Yopish" className="grid size-7 place-items-center rounded-md text-fg-muted hover:bg-subtle">
            <X className="size-4" />
          </button>
        </div>
        <div className="px-4 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-line px-4 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-[12.5px] font-medium text-fg-muted">{label}</span>
      {children}
      {hint && <span className="block text-[12px] text-fg-faint">{hint}</span>}
    </label>
  );
}

export const inputCls =
  "h-9 w-full rounded-md border border-line-strong bg-canvas px-3 text-[13.5px] text-fg outline-none transition-colors placeholder:text-fg-faint focus:border-brand focus:ring-2 focus:ring-brand-tint";

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cn(inputCls, props.className)} />;
}

/** Themed select (custom menu, not the OS sheet). Same API as <select>: value, onChange(e), <option> children. */
export function Select({
  className,
  children,
  value,
  onChange,
  disabled,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  const options = optionsFromChildren(children);
  return (
    <Dropdown
      value={String(value ?? "")}
      options={options}
      ariaLabel={props["aria-label"]}
      onChange={(v) => onChange?.({ target: { value: v }, currentTarget: { value: v } } as unknown as React.ChangeEvent<HTMLSelectElement>)}
      className={cn(inputCls, "font-semibold", disabled && "pointer-events-none opacity-50", className)}
    />
  );
}

export function SubjectSelect({ value, onChange, className }: { value: string; onChange: (v: string) => void; className?: string }) {
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} className={className} aria-label="Fan">
      {SUBJECT_TREE.map((s) => (
        <option key={s.id} value={s.id}>
          {s.name}
        </option>
      ))}
    </Select>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn("relative h-5 w-9 shrink-0 rounded-full transition-colors", checked ? "bg-brand" : "bg-line-strong")}
    >
      <span className={cn("absolute left-0 top-0.5 size-4 rounded-full bg-white transition-transform", checked ? "translate-x-4" : "translate-x-0.5")} />
    </button>
  );
}

export function EmptyState({ icon, title, description, action }: { icon?: React.ReactNode; title: string; description?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      {icon && <span className="grid size-10 place-items-center rounded-lg bg-subtle text-fg-muted [&_svg]:size-5">{icon}</span>}
      <div className="space-y-1">
        <p className="text-[14px] font-medium text-fg">{title}</p>
        {description && <p className="max-w-sm text-[13px] text-fg-muted">{description}</p>}
      </div>
      {action}
    </div>
  );
}

export function Badge({ children, tone = "neutral", className }: { children: React.ReactNode; tone?: "neutral" | "brand" | "ok" | "bad" | "opp" | "info"; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center gap-1 whitespace-nowrap rounded px-1.5 text-[11.5px] font-medium",
        tone === "neutral" && "bg-subtle text-fg-muted",
        tone === "brand" && "bg-brand-tint text-brand-text",
        tone === "ok" && "bg-ok-tint text-ok",
        tone === "bad" && "bg-bad-tint text-bad",
        tone === "opp" && "bg-opp-tint text-opp",
        tone === "info" && "bg-info-tint text-info",
        className,
      )}
    >
      {children}
    </span>
  );
}

export function StatCell({ label, value, sub, className }: { label: string; value: React.ReactNode; sub?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("bg-elev p-3.5", className)}>
      <p className="text-[12px] text-fg-muted">{label}</p>
      <p className="tabular mt-1 text-[20px] font-semibold tracking-[-0.01em] text-fg">{value}</p>
      {sub && <p className="mt-0.5 text-[12px] text-fg-muted">{sub}</p>}
    </div>
  );
}

/** A grid of stat cells separated by hairlines. */
export function StatGrid({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("grid gap-px overflow-hidden rounded-lg border border-line bg-line", className)}>{children}</div>;
}

export function SubjectDot({ subjectId, className }: { subjectId: string; className?: string }) {
  const s = SUBJECT_TREE.find((x) => x.id === subjectId);
  return <span className={cn("inline-block size-2 shrink-0 rounded-full", className)} style={{ background: s?.color }} />;
}

export const subjectName = (id: string) => SUBJECT_TREE.find((s) => s.id === id)?.name ?? id;
