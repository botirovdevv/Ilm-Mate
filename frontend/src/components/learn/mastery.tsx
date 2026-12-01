import { cn } from "@/lib/utils";

export type MasteryTone = "ok" | "opp" | "bad" | "none";

export function masteryTone(m: number): MasteryTone {
  if (m <= 0) return "none";
  if (m >= 80) return "ok";
  if (m >= 50) return "opp";
  return "bad";
}

export const masteryLabel = (m: number) => {
  const t = masteryTone(m);
  return t === "none" ? "Ishlanmagan" : t === "ok" ? "O‘zlashtirilgan" : t === "opp" ? "O‘rtacha" : "Zaif";
};

const fill: Record<MasteryTone, string> = { ok: "bg-ok", opp: "bg-opp", bad: "bg-bad", none: "bg-line-strong" };
const text: Record<MasteryTone, string> = { ok: "text-ok", opp: "text-opp", bad: "text-bad", none: "text-fg-faint" };
const tile: Record<MasteryTone, string> = {
  ok: "bg-ok-tint text-ok border-ok/30",
  opp: "bg-opp-tint text-opp border-opp/30",
  bad: "bg-bad-tint text-bad border-bad/30",
  none: "bg-subtle text-fg-faint border-line",
};

export function MasteryBar({ value, className, showValue = true }: { value: number; className?: string; showValue?: boolean }) {
  const tone = masteryTone(value);
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div className="h-1.5 min-w-12 flex-1 overflow-hidden rounded-full bg-subtle">
        <div className={cn("h-full rounded-full", fill[tone])} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
      </div>
      {showValue && <span className={cn("tabular w-9 text-right text-[12.5px] font-semibold", text[tone])}>{value > 0 ? `${value}%` : "—"}</span>}
    </div>
  );
}

export const masteryTileCls = (m: number) => tile[masteryTone(m)];
export const masteryTextCls = (m: number) => text[masteryTone(m)];

export function MasteryLegend({ className }: { className?: string }) {
  const items: [MasteryTone, string][] = [["ok", "≥80%"], ["opp", "50–80%"], ["bad", "<50%"], ["none", "Ishlanmagan"]];
  return (
    <div className={cn("flex flex-wrap items-center gap-3 text-[12px] text-fg-muted", className)}>
      {items.map(([t, l]) => (
        <span key={t} className="inline-flex items-center gap-1.5">
          <span className={cn("size-2.5 rounded-sm", fill[t])} />
          {l}
        </span>
      ))}
    </div>
  );
}

/** Spaced-repetition step indicator: 1-3-7-14-30 days. */
export function StepIndicator({ step, mastered }: { step: number; mastered?: boolean }) {
  const steps = [1, 3, 7, 14, 30];
  return (
    <div className="flex items-center gap-0.5" aria-label={`Takrorlash bosqichi ${step + 1} / 5`}>
      {steps.map((d, i) => (
        <span
          key={d}
          className={cn(
            "tabular grid h-5 min-w-6 place-items-center rounded px-1 text-[10.5px] font-semibold",
            mastered || i < step ? "bg-ok-tint text-ok" : i === step ? "bg-brand text-brand-fg" : "bg-subtle text-fg-faint",
          )}
        >
          {d}
        </span>
      ))}
    </div>
  );
}
