"use client";

import { useEffect, useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

export const THEME_KEY = "ilm-mate:theme";

/** What the user picked. "system" (the default) follows the OS setting. */
export type ThemePref = "system" | "light" | "dark";
export type Theme = "light" | "dark";

/**
 * Runs before paint to avoid a theme flash. Without a stored choice the site follows the OS
 * (prefers-color-scheme). data-theme is the resolved theme, data-theme-pref the stored choice.
 */
export const themeInitScript = `try{var t=localStorage.getItem("${THEME_KEY}");var p=t==="light"||t==="dark"?t:"system";var d=document.documentElement;d.setAttribute("data-theme",p==="system"?(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"):p);d.setAttribute("data-theme-pref",p)}catch(e){}`;

const systemTheme = (): Theme => (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");

export function readThemePref(): ThemePref {
  const p = document.documentElement.getAttribute("data-theme-pref");
  return p === "light" || p === "dark" ? p : "system";
}

/** Stores a theme choice and applies it to <html>. */
export function applyTheme(pref: ThemePref) {
  const d = document.documentElement;
  d.setAttribute("data-theme", pref === "system" ? systemTheme() : pref);
  d.setAttribute("data-theme-pref", pref);
  try {
    if (pref === "system") localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, pref);
  } catch {}
}

const subscribe = (cb: () => void) => {
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-theme-pref"] });
  return () => mo.disconnect();
};

/** The resolved theme currently on <html>. */
export function useTheme(): Theme {
  return useSyncExternalStore(
    subscribe,
    () => (document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark"),
    () => "dark",
  );
}

/** The stored choice (system / light / dark). */
export function useThemePref(): ThemePref {
  return useSyncExternalStore(subscribe, readThemePref, () => "system");
}

/** Mount once: while the choice is "system", follow OS theme changes live. */
export function ThemeSync() {
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      if (readThemePref() === "system") document.documentElement.setAttribute("data-theme", systemTheme());
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return null;
}

/** Quick light/dark switch (sidebar, mobile header); stores an explicit choice. */
export function ThemeToggle({ className }: { className?: string }) {
  const t = useTranslations("common");
  const theme = useTheme();
  return (
    <button
      onClick={() => applyTheme(theme === "dark" ? "light" : "dark")}
      aria-label={t("theme")}
      className={cn(
        "grid size-8 place-items-center rounded-md text-fg-muted transition-colors hover:bg-subtle hover:text-fg",
        className,
      )}
    >
      {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </button>
  );
}
