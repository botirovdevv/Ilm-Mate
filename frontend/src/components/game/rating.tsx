import { cn } from "@/lib/utils";
import { titleFor } from "@/lib/rating";

/** Inline SVG sparkline for rating history. */
export function RatingSparkline({
  points,
  className,
  width = 96,
  height = 28,
}: {
  points: number[];
  className?: string;
  width?: number;
  height?: number;
}) {
  if (points.length < 2) return null;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const step = width / (points.length - 1);
  const xy = points.map((p, i) => [i * step, height - 2 - ((p - min) / span) * (height - 4)] as const);
  const d = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const up = points[points.length - 1] >= points[0];
  const color = up ? "var(--ok)" : "var(--bad)";
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className={className} aria-hidden>
      <path d={`${d} L${width} ${height} L0 ${height} Z`} fill={color} opacity={0.1} />
      <path d={d} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export function RatingDelta({ delta, className }: { delta: number; className?: string }) {
  return (
    <span
      className={cn(
        "tabular text-[13px] font-medium",
        delta > 0 ? "text-ok" : delta < 0 ? "text-bad" : "text-fg-muted",
        className,
      )}
    >
      {delta > 0 ? "+" : delta < 0 ? "−" : "±"}
      {Math.abs(delta)}
    </span>
  );
}

export function TitleBadge({ rating, className }: { rating: number; className?: string }) {
  const t = titleFor(rating);
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center rounded border border-line px-1.5 text-[11.5px] font-medium text-fg-muted",
        className,
      )}
    >
      {t.uz}
    </span>
  );
}

export type Outcome = "win" | "loss" | "draw";

export function ResultChip({ outcome, label }: { outcome: Outcome; label: string }) {
  return (
    <span
      className={cn(
        "inline-grid size-5 place-items-center rounded text-[11px] font-semibold",
        outcome === "win" && "bg-ok-tint text-ok",
        outcome === "loss" && "bg-bad-tint text-bad",
        outcome === "draw" && "bg-subtle text-draw",
      )}
    >
      {label}
    </span>
  );
}
