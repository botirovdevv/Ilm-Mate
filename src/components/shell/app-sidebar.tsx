"use client";

import { useRef, useState } from "react";
import { Bell, ChevronDown, Mail, Search, Settings, Users } from "lucide-react";
import { Link, usePathname } from "@/i18n/navigation";
import { Logo } from "@/components/brand/logo";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { useSession } from "@/lib/stores/session-store";
import { cn } from "@/lib/utils";
import { NAV_SECTIONS, type NavSection } from "./nav-config";

const PRIMARY = ["play", "practice", "learn"];
import { ThemeToggle } from "./theme-toggle";
import { useCommand } from "./command-store";

export function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(href + "/");
}

export function sectionActive(pathname: string, s: NavSection) {
  return s.match.some((m) => pathname === m || pathname.startsWith(m.endsWith("/") ? m : m + "/") || pathname.startsWith(m));
}

/** chess.com-style rail: few bold sections, each opening a flyout on hover/focus. */
export function AppSidebar() {
  const pathname = usePathname();
  const user = useSession((s) => s.user);
  const openCommand = useCommand((s) => s.setOpen);
  const [open, setOpen] = useState<string | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const show = (key: string) => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    setOpen(key);
  };
  const hide = () => {
    closeTimer.current = setTimeout(() => setOpen(null), 120);
  };

  const [more, setMore] = useState(false);

  return (
    <aside className="sticky top-0 z-40 hidden h-dvh w-[184px] shrink-0 flex-col bg-sidebar lg:flex" onMouseLeave={hide}>
      <Link href="/home" aria-label="Ilm-Mate" className="flex h-16 items-center px-4">
        <Logo />
      </Link>

      <nav className="flex-1 space-y-0.5 px-2" aria-label="Asosiy menyu">

        {NAV_SECTIONS.filter((s) => PRIMARY.includes(s.key) || more).map((s) => {
          const Icon = s.icon;
          const active = sectionActive(pathname, s);
          const isOpen = open === s.key;
          return (
            <div key={s.key} className="relative" onMouseEnter={() => show(s.key)} onFocus={() => show(s.key)} onBlur={hide}>
              <Link
                href={s.href}
                aria-haspopup="menu"
                aria-expanded={isOpen}
                className={cn(
                  "flex h-12 items-center gap-3 rounded-md px-3 text-[17px] font-bold transition-colors",
                  active || isOpen ? "bg-black/25 text-fg" : "text-fg/90 hover:bg-black/20 hover:text-fg",
                )}
              >
                <Icon className="size-6" style={{ color: s.color }} strokeWidth={2.25} />
                {s.label}
              </Link>

              {isOpen && (
                <div
                  role="menu"
                  onMouseEnter={() => show(s.key)}
                  className="absolute left-full top-0 z-50 ml-1 w-[264px] rounded-lg border border-black/30 bg-[color-mix(in_oklab,var(--sidebar)_88%,black)] p-1.5 shadow-[0_16px_40px_rgba(0,0,0,.45)]"
                >
                  {s.groups.map((g, gi) => (
                    <div key={gi} className={cn(gi > 0 && "mt-1.5 border-t border-white/10 pt-1.5")}>
                      {g.map((leaf) => {
                        const LeafIcon = leaf.icon;
                        return (
                          <Link
                            key={leaf.key}
                            role="menuitem"
                            href={leaf.href}
                            onClick={() => setOpen(null)}
                            className="flex h-11 items-center gap-3 rounded-md px-3 text-[15px] font-semibold text-fg transition-colors hover:bg-white/10"
                          >
                            <LeafIcon className="size-5" style={{ color: leaf.color }} strokeWidth={2.25} />
                            <span className="flex-1">{leaf.label}</span>
                            {leaf.badge ? (
                              <span className="tabular rounded bg-brand px-1.5 text-[11px] font-bold text-brand-fg">{leaf.badge}</span>
                            ) : null}
                          </Link>
                        );
                      })}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
        <button
          onClick={() => setMore((v) => !v)}
          onMouseEnter={() => setOpen(null)}
          className="flex h-12 w-full items-center gap-3 rounded-md px-3 text-[17px] font-bold text-fg-muted transition-colors hover:bg-black/20 hover:text-fg"
        >
          <ChevronDown className={cn("size-6 transition-transform", more && "rotate-180")} />
          {more ? "Kamroq" : "Ko‘proq"}
        </button>
      </nav>

      <div className="px-2 pb-1">
        <button
          onClick={() => openCommand(true)}
          onMouseEnter={() => setOpen(null)}
          className="flex h-11 w-full items-center gap-3 rounded-md px-3 text-[16px] font-semibold text-fg-muted transition-colors hover:bg-black/20 hover:text-fg"
        >
          <Search className="size-5" />
          Qidirish
        </button>
        <Link
          href={`/profile/${user.username}`}
          className="flex h-11 items-center gap-3 rounded-md px-2 transition-colors hover:bg-black/20"
        >
          <PlayerAvatar name={user.name} color={user.avatarColor} size={28} className="rounded-md" />
          <span className="min-w-0 flex-1 truncate text-[16px] font-bold text-fg">{user.username}</span>
        </Link>
      </div>
      <div className="flex items-center justify-between px-3 pb-3 pt-1">
        {[
          { href: "/friends", icon: Users, label: "Do‘stlar" },
          { href: "/messages", icon: Mail, label: "Xabarlar" },
          { href: "/notifications", icon: Bell, label: "Bildirishnomalar", dot: true },
          { href: "/settings", icon: Settings, label: "Sozlamalar" },
        ].map(({ href, icon: Icon, label, dot }) => (
          <Link
            key={href}
            href={href}
            aria-label={label}
            title={label}
            className={cn(
              "relative grid size-9 place-items-center rounded-md transition-colors hover:bg-black/20 hover:text-fg",
              isActive(pathname, href) ? "text-fg" : "text-fg-muted",
            )}
          >
            <Icon className="size-5" />
            {dot && <span className="absolute right-1.5 top-1.5 size-2 rounded-full bg-brand ring-2 ring-sidebar" />}
          </Link>
        ))}
        <ThemeToggle />
      </div>
    </aside>
  );
}
