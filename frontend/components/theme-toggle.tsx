"use client";

import { Moon, SunMedium } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

const THEME_STORAGE_KEY = "nexora-theme";

export type AppTheme = "light" | "dark";

function resolveInitialTheme(): AppTheme {
  if (typeof window === "undefined") {
    return "light";
  }

  const storedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
  if (storedTheme === "light" || storedTheme === "dark") {
    return storedTheme;
  }

  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function applyTheme(theme: AppTheme) {
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
}

export function ThemeToggle({
  className,
}: {
  className?: string;
}) {
  const [theme, setTheme] = useState<AppTheme>("light");
  const [mounted, setMounted] = useState(false);
  const isDark = theme === "dark";

  useEffect(() => {
    const nextTheme = resolveInitialTheme();
    setTheme(nextTheme);
    applyTheme(nextTheme);
    setMounted(true);
  }, []);

  function handleToggle() {
    const nextTheme: AppTheme = isDark ? "light" : "dark";
    setTheme(nextTheme);
    applyTheme(nextTheme);
    window.localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
  }

  return (
    <button
      type="button"
      onClick={handleToggle}
      className={cn(
        "theme-toggle-button inline-flex h-11 items-center gap-2 rounded-full border border-red-100 bg-white px-4 text-sm font-bold text-red-700 shadow-[0_10px_22px_rgba(220,38,38,0.08)] transition hover:border-red-200 hover:bg-red-50",
        className,
      )}
      aria-label={mounted && isDark ? "Aktifkan light mode" : "Aktifkan dark mode"}
      title={mounted && isDark ? "Aktifkan light mode" : "Aktifkan dark mode"}
    >
      {mounted && isDark ? <SunMedium className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
      <span className="hidden sm:inline">{mounted && isDark ? "Light" : "Dark"}</span>
    </button>
  );
}
