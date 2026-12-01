"use client";

import { useEffect, useMemo, useState } from "react";
import { CornerDownLeft, Search } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { ALL_LEAVES } from "./nav-config";
import { useNavAllowed } from "@/lib/api/moderation";
import { useCommand } from "./command-store";

export function CommandPalette() {
  const router = useRouter();
  const { open, setOpen } = useCommand();
  const [q, setQ] = useState("");
  const [cursor, setCursor] = useState(0);
  const allowed = useNavAllowed();
  const [modOk, adminOk] = [allowed("mod"), allowed("admin")];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(!useCommand.getState().open);
      }
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setOpen]);

  const items = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const ok = (key: string) => (key === "mod" ? modOk : key === "admin" ? adminOk : true);
    return ALL_LEAVES.filter((i) => ok(i.key) && (!needle || i.label.toLowerCase().includes(needle)));
  }, [q, modOk, adminOk]);

  useEffect(() => setCursor(0), [q, open]);

  if (!open) return null;
  const go = (href: string) => {
    setOpen(false);
    setQ("");
    router.push(href);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 px-4 pt-[12vh]" onClick={() => setOpen(false)}>
      <div
        role="dialog"
        aria-modal
        className="w-full max-w-lg overflow-hidden rounded-xl border border-line bg-elev shadow-[0_16px_48px_rgba(0,0,0,.35)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-line px-3">
          <Search className="size-4 text-fg-faint" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") setCursor((c) => Math.min(items.length - 1, c + 1));
              if (e.key === "ArrowUp") setCursor((c) => Math.max(0, c - 1));
              if (e.key === "Enter" && items[cursor]) go(items[cursor].href);
            }}
            placeholder="Sahifa yoki bo‘lim qidirish…"
            className="h-11 flex-1 bg-transparent text-[14px] text-fg outline-none placeholder:text-fg-faint"
          />
        </div>
        <ul className="max-h-80 overflow-y-auto p-1.5">
          {items.map((item, i) => {
            const Icon = item.icon;
            return (
              <li key={item.key}>
                <button
                  onMouseEnter={() => setCursor(i)}
                  onClick={() => go(item.href)}
                  className={cn(
                    "flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-[13.5px]",
                    i === cursor ? "bg-subtle text-fg" : "text-fg-muted",
                  )}
                >
                  <Icon className="size-4" style={{ color: item.color }} />
                  <span className="flex-1 text-left">{item.label}</span>
                  {i === cursor && <CornerDownLeft className="size-3.5 text-fg-faint" />}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
