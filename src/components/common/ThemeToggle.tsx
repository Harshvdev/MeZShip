"use client";

import { Moon, Sun } from "lucide-react";
import { toggleRenderedColorScheme } from "@/lib/theme";

interface ThemeToggleProps {
  className?: string;
}

export function ThemeToggle({ className = "" }: ThemeToggleProps) {
  return (
    <button
      type="button"
      onClick={() => toggleRenderedColorScheme()}
      title="Toggle color theme"
      className={`p-1.5 sm:p-2 rounded-lg bg-surface hover:bg-surface-raised border border-line hover:border-line-bright text-ash hover:text-paper transition-colors flex items-center justify-center shrink-0 ${className}`}
    >
      <span className="theme-show-when-light items-center justify-center">
        <Moon className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
        <span className="sr-only">Switch to dark theme</span>
      </span>
      <span className="theme-show-when-dark items-center justify-center">
        <Sun className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
        <span className="sr-only">Switch to light theme</span>
      </span>
    </button>
  );
}
