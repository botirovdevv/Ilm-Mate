import { cn } from "@/lib/utils";

/** Two facing halves: a duel. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn("size-6", className)} aria-hidden>
      <rect x="1" y="1" width="22" height="22" rx="6" fill="var(--fg)" />
      <path d="M7 1h0a6 6 0 0 0-6 6v10a6 6 0 0 0 6 6h4V1z" fill="var(--brand)" />
      <path d="M12 6.5l5 5.5-5 5.5" fill="none" stroke="var(--canvas)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("flex items-center gap-2", className)}>
      <LogoMark />
      <span className="text-[17px] font-bold tracking-[-0.01em] text-fg">Ilm-Mate</span>
    </span>
  );
}
