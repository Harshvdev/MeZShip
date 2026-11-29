"use client";

import { useState, useEffect, useCallback } from "react";

export type ColorSchemePreference = "light" | "dark" | "light dark";
export type ResolvedColorScheme = "light" | "dark";

export const COLOR_SCHEME_STORAGE_KEY = "color-scheme";
export const DEFAULT_COLOR_SCHEME: ColorSchemePreference = "light";
export const LIGHT_THEME_COLOR = "#F7FAF8";
export const DARK_THEME_COLOR = "#0A0F0D";
const THEME_CHANGE_EVENT = "mezship-theme-change";

export function isValidColorScheme(value: unknown): value is ColorSchemePreference {
  return value === "light" || value === "dark" || value === "light dark";
}

export function getStoredColorScheme(): ColorSchemePreference {
  if (typeof window === "undefined") return DEFAULT_COLOR_SCHEME;
  try {
    const stored = window.localStorage.getItem(COLOR_SCHEME_STORAGE_KEY);
    if (isValidColorScheme(stored)) {
      return stored;
    }
  } catch {
    // Ignore storage access errors (e.g. blocked site data)
  }
  return DEFAULT_COLOR_SCHEME;
}

export function getSystemColorScheme(): ResolvedColorScheme {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return "light";
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function resolveColorScheme(
  preference: ColorSchemePreference,
  systemScheme: ResolvedColorScheme = getSystemColorScheme()
): ResolvedColorScheme {
  if (preference === "light dark") {
    return systemScheme;
  }
  return preference;
}

export function syncColorSchemeMeta(preference: ColorSchemePreference): void {
  if (typeof document === "undefined") return;

  const colorSchemeMeta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (colorSchemeMeta) {
    colorSchemeMeta.content = preference;
  }

  const resolved = resolveColorScheme(preference);
  const themeColorMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (themeColorMeta) {
    themeColorMeta.content = resolved === "dark" ? DARK_THEME_COLOR : LIGHT_THEME_COLOR;
  }
}

export function applyColorScheme(preference: ColorSchemePreference, persist = true): void {
  if (typeof window === "undefined") return;

  if (persist) {
    try {
      window.localStorage.setItem(COLOR_SCHEME_STORAGE_KEY, preference);
    } catch {
      // Still apply theme even when persistence is unavailable
    }
  }

  syncColorSchemeMeta(preference);
  window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: preference }));
}

export function toggleRenderedColorScheme(): ResolvedColorScheme {
  const current = resolveColorScheme(getStoredColorScheme());
  const next: ResolvedColorScheme = current === "dark" ? "light" : "dark";
  applyColorScheme(next, true);
  return next;
}

export function useThemePreference() {
  const [preference, setPreference] = useState<ColorSchemePreference>(DEFAULT_COLOR_SCHEME);
  const [systemScheme, setSystemScheme] = useState<ResolvedColorScheme>("light");

  useEffect(() => {
    const syncState = () => {
      const stored = getStoredColorScheme();
      setPreference(stored);
      syncColorSchemeMeta(stored);
    };

    setSystemScheme(getSystemColorScheme());
    syncState();

    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const handleMediaChange = (event: MediaQueryListEvent) => {
      setSystemScheme(event.matches ? "dark" : "light");
      // Refresh theme-color if following system; never delete an explicit stored value.
      syncColorSchemeMeta(getStoredColorScheme());
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key === COLOR_SCHEME_STORAGE_KEY || event.key === null) {
        syncState();
      }
    };

    const handleThemeEvent = () => {
      setPreference(getStoredColorScheme());
    };

    mediaQuery.addEventListener("change", handleMediaChange);
    window.addEventListener("storage", handleStorage);
    window.addEventListener(THEME_CHANGE_EVENT, handleThemeEvent);

    return () => {
      mediaQuery.removeEventListener("change", handleMediaChange);
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener(THEME_CHANGE_EVENT, handleThemeEvent);
    };
  }, []);

  const updatePreference = useCallback((next: ColorSchemePreference) => {
    applyColorScheme(next, true);
  }, []);

  return {
    preference,
    systemScheme,
    resolvedScheme: resolveColorScheme(preference, systemScheme),
    setPreference: updatePreference,
  };
}
