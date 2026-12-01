"use client";

import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

export const THEME_KEY = "ilm-mate:theme";

/**
 * Runs before paint to avoid a theme flash. Dark is the default for the app.
 * data-theme-pref records an explicit choice ("light" | "dark" | "none"): marketing pages (/, /login, /register)
 * are light unless it is "dark".
 */
export const themeInitScript = `try{var t=localStorage.getItem("${THEME_KEY}");var d=document.documentElement;var m=/^\\/((ru|en)\\/?)?(login|register)?\\/?$/.test(location.pathname);d.setAttribute("data-theme",t==="light"||(t!=="dark"&&m)?"light":"dark");d.setAttribute("data-theme-pref",t==="light"||t==="dark"?t:"none")}catch(e){}`;

/** Stores an explicit theme choice and applies it to <html>. */
export function applyTheme(next: "dark" | "light") {
  const d = document.documentElement;
  d.setAttribute("data-theme", next);
  d.setAttribute("data-theme-pref", next);
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {}
}

export function ThemeToggle({ className }: { className?: string }) {
  const t = useTranslations("common");
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  useEffect(() => {
    setTheme(document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark");
  }, []);
  const toggle = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    applyTheme(next);
  };
  return (
    <button
      onClick={toggle}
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
