"use client";

import { Children, isValidElement, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export interface DropdownOption {
  value: string;
  label: React.ReactNode;
  icon?: React.ReactNode;
}

/**
 * Themed replacement for the native <select> menu (which renders as an OS sheet).
 * The menu is portalled so it is never clipped by overflow-hidden panels.
 */
export function Dropdown({
  value,
  onChange,
  options,
  children,
  className,
  menuClassName,
  ariaLabel,
  chevron = true,
}: {
  value: string;
  onChange: (v: string) => void;
  options: DropdownOption[];
  /** Custom trigger content; defaults to the selected option's icon + label. */
  children?: React.ReactNode;
  className?: string;
  menuClassName?: string;
  ariaLabel?: string;
  chevron?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [rect, setRect] = useState<{ left: number; top: number; width: number; up: boolean } | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLUListElement>(null);
  const id = useId();
  const selected = options.find((o) => o.value === value);

  const place = useCallback(() => {
    const r = trigger.current?.getBoundingClientRect();
    if (!r) return;
    const menuH = Math.min(320, options.length * 44 + 12);
    const up = r.bottom + menuH + 8 > window.innerHeight && r.top > menuH + 8;
    setRect({ left: r.left, top: up ? r.top - menuH - 6 : r.bottom + 6, width: r.width, up });
  }, [options.length]);

  useLayoutEffect(() => {
    if (!open) return;
    place();
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    const onMove = () => place();
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
  }, [open, place, options, value]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!trigger.current?.contains(t) && !menu.current?.contains(t)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  useEffect(() => {
    if (open) menu.current?.querySelectorAll("li")[active]?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  const choose = (v: string) => {
    if (v !== value) onChange(v);
    setOpen(false);
    trigger.current?.focus();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      setOpen(true);
      return;
    }
    if (!open) return;
    if (e.key === "Escape") { e.preventDefault(); setOpen(false); }
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(options.length - 1, a + 1)); }
    if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (options[active]) choose(options[active].value); }
    if (e.key === "Tab") setOpen(false);
  };

  return (
    <>
      <button
        ref={trigger}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={id}
        aria-label={ariaLabel}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={onKey}
        className={cn("relative flex items-center gap-2 text-left", className)}
      >
        {children ?? (
          <>
            {selected?.icon}
            <span className="min-w-0 flex-1 truncate">{selected?.label}</span>
          </>
        )}
        {chevron && <ChevronDown className={cn("ml-auto size-4 shrink-0 text-fg-muted transition-transform", open && "rotate-180")} />}
      </button>

      {open &&
        rect &&
        createPortal(
          <ul
            ref={menu}
            id={id}
            role="listbox"
            aria-label={ariaLabel}
            onKeyDown={onKey}
            style={{ left: rect.left, top: rect.top, minWidth: Math.max(rect.width, 160) }}
            className={cn(
              "fixed z-[60] max-h-80 overflow-y-auto rounded-lg border border-line p-1.5",
              "bg-elev shadow-[0_16px_40px_rgba(0,0,0,.14)] dark:bg-[color-mix(in_oklab,var(--elev)_92%,black)] dark:shadow-[0_16px_40px_rgba(0,0,0,.45)]",
              "animate-in fade-in-0 zoom-in-95 duration-100",
              menuClassName,
            )}
          >
            {options.map((o, i) => {
              const isSel = o.value === value;
              return (
                <li
                  key={o.value}
                  role="option"
                  aria-selected={isSel}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => choose(o.value)}
                  className={cn(
                    "flex h-11 cursor-pointer items-center gap-2.5 rounded-md px-3 text-[15px] font-semibold",
                    i === active ? "bg-hover text-fg" : "text-fg/90",
                    isSel && "text-brand-text",
                  )}
                >
                  {o.icon}
                  <span className="min-w-0 flex-1 truncate">{o.label}</span>
                  {isSel && <Check className="size-4 shrink-0 text-brand-text" strokeWidth={3} />}
                </li>
              );
            })}
          </ul>,
          document.body,
        )}
    </>
  );
}

/** Reads <option value>label</option> children into Dropdown options. */
export function optionsFromChildren(children: React.ReactNode): DropdownOption[] {
  const out: DropdownOption[] = [];
  Children.forEach(children, (child) => {
    if (!isValidElement<{ value?: string | number; children?: React.ReactNode }>(child)) return;
    if (child.type === "option") out.push({ value: String(child.props.value ?? ""), label: child.props.children });
    else if (child.props.children) out.push(...optionsFromChildren(child.props.children));
  });
  return out;
}
