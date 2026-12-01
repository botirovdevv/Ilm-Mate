import Image from "next/image";
import { cn } from "@/lib/utils";

/*
 * Ilm-Mate brand. Sources: brand-source/ (original artwork). Generated assets:
 *   public/brand/ilm-mate-mark.png      — the app mark, transparent, 512×512
 *   public/brand/ilm-mate-wordmark.png  — "Ilm-Mate" lettering as a white alpha mask (recoloured with CSS)
 *   src/app/{icon,apple-icon,opengraph-image}.png, src/app/favicon.ico
 */

/** The green app mark. Size it with className (default 24px). Decorative: pair it with a label. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <Image
      src="/brand/ilm-mate-mark.png"
      alt=""
      aria-hidden
      width={64}
      height={64}
      priority
      className={cn("size-6 shrink-0 select-none", className)}
      draggable={false}
    />
  );
}

/** "Ilm-Mate" lettering in the current text colour (works on light and dark). Height sets the size. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span
      role="img"
      aria-label="Ilm-Mate"
      className={cn("inline-block h-[18px] shrink-0 bg-current", className)}
      style={{
        aspectRatio: "818 / 160",
        WebkitMask: "url(/brand/ilm-mate-wordmark.png) center / contain no-repeat",
        mask: "url(/brand/ilm-mate-wordmark.png) center / contain no-repeat",
      }}
    />
  );
}

/** Mark + lettering, used in navigation, auth and footers. */
export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("flex items-center gap-2 text-fg", className)}>
      <LogoMark className="size-7" />
      <Wordmark />
    </span>
  );
}
