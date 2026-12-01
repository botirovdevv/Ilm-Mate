"use client";

import { useState } from "react";
import { Bell, Search, X } from "lucide-react";
import { Link, usePathname } from "@/i18n/navigation";
import { LogoMark } from "@/components/brand/logo";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { useSession } from "@/lib/stores/session-store";
import { useUnreadCounts } from "@/lib/api";
import { useNavAllowed } from "@/lib/api/moderation";
import { cn } from "@/lib/utils";
import { MOBILE_TABS, NAV_SECTIONS } from "./nav-config";
import { isActive, sectionActive } from "./app-sidebar";
import { ThemeToggle } from "./theme-toggle";
import { useCommand } from "./command-store";

export function MobileTopBar() {
  const user = useSession((s) => s.user);
  const openCommand = useCommand((s) => s.setOpen);
  const unread = useUnreadCounts();
  return (
    <header className="sticky top-0 z-30 flex h-12 items-center gap-2 bg-sidebar px-3 lg:hidden">
      <Link href="/home" aria-label="Ilm-Mate">
        <LogoMark />
      </Link>
      <Link href={`/profile/${user.username}`} className="tabular ml-1 rounded-md bg-black/25 px-2 py-0.5 text-[13px] font-bold text-fg">
        {user.rating}
      </Link>
      <div className="ml-auto flex items-center">
        <button onClick={() => openCommand(true)} aria-label="Qidirish" className="grid size-9 place-items-center rounded-md text-fg-muted hover:bg-black/20">
          <Search className="size-[18px]" />
        </button>
        <Link href="/notifications" aria-label="Bildirishnomalar" className="relative grid size-9 place-items-center rounded-md text-fg-muted hover:bg-black/20">
          <Bell className="size-[18px]" />
          {unread.notifications > 0 && <span className="absolute right-2 top-2 size-1.5 rounded-full bg-brand" />}
        </Link>
        <ThemeToggle />
      </div>
    </header>
  );
}

export function MobileTabBar() {
  const pathname = usePathname();
  const user = useSession((s) => s.user);
  const [menu, setMenu] = useState(false);
  const allowed = useNavAllowed();
  return (
    <>
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-black/30 bg-sidebar pb-[env(safe-area-inset-bottom)] lg:hidden">
        {MOBILE_TABS.map((tab) => {
          const Icon = tab.icon;
          const section = NAV_SECTIONS.find((s) => s.key === tab.key);
          const active = tab.key === "more" ? menu : section ? sectionActive(pathname, section) : isActive(pathname, tab.href);
          const cls = cn("flex h-14 flex-col items-center justify-center gap-1 text-[11px] font-semibold", active ? "text-fg" : "text-fg-faint");
          return tab.key === "more" ? (
            <button key={tab.key} onClick={() => setMenu(true)} className={cls}>
              <Icon className="size-5" /> {tab.label}
            </button>
          ) : (
            <Link key={tab.key} href={tab.href} aria-current={active ? "page" : undefined} className={cls}>
              <Icon className={cn("size-5", active && "text-brand-text")} /> {tab.label}
            </Link>
          );
        })}
      </nav>

      {menu && (
        <div className="fixed inset-0 z-50 bg-black/50 lg:hidden" onClick={() => setMenu(false)}>
          <div className="absolute inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto rounded-t-2xl bg-sidebar p-3 pb-8" onClick={(e) => e.stopPropagation()}>
            <div className="mb-2 flex items-center justify-between px-1">
              <Link href={`/profile/${user.username}`} onClick={() => setMenu(false)} className="flex items-center gap-2.5">
                <PlayerAvatar name={user.name} color={user.avatarColor} size={32} className="rounded-md" />
                <span className="text-[15px] font-bold text-fg">{user.name}</span>
                <span className="tabular text-[13px] font-semibold text-fg-muted">{user.rating}</span>
              </Link>
              <button onClick={() => setMenu(false)} aria-label="Yopish" className="grid size-9 place-items-center rounded-md text-fg-muted">
                <X className="size-5" />
              </button>
            </div>
            {NAV_SECTIONS.map((s) => {
              const Icon = s.icon;
              return (
                <div key={s.key} className="border-t border-white/5 py-2">
                  <p className="flex items-center gap-2 px-2 pb-1 text-[13px] font-bold text-fg-muted">
                    <Icon className="size-4" style={{ color: s.color }} /> {s.label}
                  </p>
                  <div className="grid grid-cols-2 gap-1">
                    {s.groups.flat().filter((leaf) => allowed(leaf.key)).map((leaf) => {
                      const L = leaf.icon;
                      return (
                        <Link key={leaf.key} href={leaf.href} onClick={() => setMenu(false)} className="flex h-11 items-center gap-2.5 rounded-md px-2.5 text-[14px] font-semibold text-fg hover:bg-white/10">
                          <L className="size-[18px]" style={{ color: leaf.color }} /> {leaf.label}
                        </Link>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}
