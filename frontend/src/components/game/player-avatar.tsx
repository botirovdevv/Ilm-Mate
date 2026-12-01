import { cn } from "@/lib/utils";

export function PlayerAvatar({
  name,
  color,
  size = 40,
  className,
  ring,
}: {
  name: string;
  color: string;
  size?: number;
  className?: string;
  ring?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn("grid shrink-0 place-items-center rounded-full font-semibold text-white", className)}
      style={{
        width: size,
        height: size,
        background: color,
        fontSize: size * 0.4,
        boxShadow: ring ? `0 0 0 2px var(--canvas), 0 0 0 3.5px ${ring}` : undefined,
      }}
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}
