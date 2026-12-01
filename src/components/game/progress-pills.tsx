import type { Pip } from "@/lib/stores/duel-store";
import { cn } from "@/lib/utils";

const LABEL: Record<Pip, string> = { correct: "to‘g‘ri", wrong: "xato", pending: "—" };

export function ProgressPills({
  pips,
  current,
  tone,
  label,
}: {
  pips: Pip[];
  current?: number;
  tone: "sky" | "sun";
  label: string;
}) {
  return (
    <ol className="flex gap-1" aria-label={label}>
      {pips.map((p, i) => (
        <li
          key={i}
          aria-label={`${i + 1}: ${LABEL[p]}`}
          className={cn(
            "h-1.5 flex-1 rounded-full transition-colors duration-300",
            p === "correct" && "bg-ok",
            p === "wrong" && "bg-bad",
            p === "pending" && (i === current ? (tone === "sky" ? "bg-brand/35" : "bg-opp/35") : "bg-subtle"),
          )}
        />
      ))}
    </ol>
  );
}
