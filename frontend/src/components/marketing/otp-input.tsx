"use client";

import { useRef } from "react";
import { cn } from "@/lib/utils";

/** Six one-digit boxes: types forward, backspaces back, accepts a pasted code. */
export function OtpInput({
  value,
  onChange,
  length = 6,
  invalid,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  length?: number;
  invalid?: boolean;
  autoFocus?: boolean;
}) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const digits = Array.from({ length }, (_, i) => value[i] ?? "");
  const focus = (i: number) => refs.current[Math.max(0, Math.min(length - 1, i))]?.focus();

  const set = (i: number, d: string) => {
    const next = digits.slice();
    next[i] = d;
    onChange(next.join("").slice(0, length));
  };

  return (
    <div className="flex justify-between gap-2" role="group" aria-label="Tasdiqlash kodi">
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          value={d}
          autoFocus={autoFocus && i === 0}
          inputMode="numeric"
          autoComplete={i === 0 ? "one-time-code" : "off"}
          maxLength={1}
          aria-label={`${i + 1}-raqam`}
          aria-invalid={invalid}
          onChange={(e) => {
            const v = e.target.value.replace(/\D/g, "");
            if (!v) return set(i, "");
            if (v.length > 1) {
              // pasted or autofilled the whole code into one box
              onChange((digits.slice(0, i).join("") + v).slice(0, length));
              return focus(i + v.length);
            }
            set(i, v);
            focus(i + 1);
          }}
          onKeyDown={(e) => {
            if (e.key === "Backspace" && !d) {
              e.preventDefault();
              set(i - 1, "");
              focus(i - 1);
            }
            if (e.key === "ArrowLeft") focus(i - 1);
            if (e.key === "ArrowRight") focus(i + 1);
          }}
          onPaste={(e) => {
            const v = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, length);
            if (!v) return;
            e.preventDefault();
            onChange(v);
            focus(v.length);
          }}
          onFocus={(e) => e.target.select()}
          className={cn(
            "tabular h-14 w-full min-w-0 rounded-2xl border bg-m-card text-center text-[24px] font-bold text-m-ink outline-none transition-[border-color,box-shadow] focus:border-m-accent focus:ring-4 focus:ring-[var(--m-accent-tint)] sm:h-16",
            invalid ? "border-m-bad" : d ? "border-m-ink/40" : "border-m-line-strong",
          )}
        />
      ))}
    </div>
  );
}
