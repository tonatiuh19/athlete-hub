import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { normalizeTheme, type AppTheme } from "@shared/theme";
import {
  bootPrefRealm,
  migrateLegacyPrefs,
  resolveEffectivePref,
  shouldUseDarkClass,
} from "@shared/preferences";

export type ResolvedTheme = "light" | "dark";

export interface ThemeContextValue {
  /** User choice: light | dark | system. */
  theme: AppTheme;
  /** What is painted right now (system resolved through the OS setting). */
  resolvedTheme: ResolvedTheme;
  systemTheme: ResolvedTheme;
  /** Paints a theme. Does not persist — use `usePreferences().setThemePref` for user changes. */
  setTheme: (theme: AppTheme) => void;
}

const DARK_QUERY = "(prefers-color-scheme: dark)";

function systemPrefersDark(): boolean {
  try {
    return typeof window !== "undefined" && window.matchMedia(DARK_QUERY).matches;
  } catch {
    return false;
  }
}

function initialTheme(): AppTheme {
  migrateLegacyPrefs();
  const pathname = typeof window !== "undefined" ? window.location.pathname : "/";
  return resolveEffectivePref({ realm: bootPrefRealm(pathname), kind: "theme", fallback: "system" });
}

/** Suppress CSS transitions for one frame so a theme switch doesn't animate every surface. */
function withoutTransitions(apply: () => void) {
  if (typeof document === "undefined") {
    apply();
    return;
  }
  const style = document.createElement("style");
  style.appendChild(
    document.createTextNode("*,*::before,*::after{transition:none!important;animation-duration:0s!important}"),
  );
  document.head.appendChild(style);
  apply();
  void window.getComputedStyle(document.body).opacity; // force reflow
  window.setTimeout(() => style.remove(), 1);
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

/**
 * In-house theme engine (replaces next-themes). Owns the `dark` class + `color-scheme` on
 * <html> and follows OS changes live for "system". Storage, account sync and cross-tab
 * updates are handled by PreferencesSync / usePreferences — this layer only paints.
 */
export default function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<AppTheme>(initialTheme);
  const [systemDark, setSystemDark] = useState<boolean>(systemPrefersDark);
  const firstPaint = useRef(true);

  useEffect(() => {
    let mql: MediaQueryList;
    try {
      mql = window.matchMedia(DARK_QUERY);
    } catch {
      return;
    }
    const onChange = () => setSystemDark(mql.matches);
    if (mql.addEventListener) mql.addEventListener("change", onChange);
    else mql.addListener(onChange);
    return () => {
      if (mql.removeEventListener) mql.removeEventListener("change", onChange);
      else mql.removeListener(onChange);
    };
  }, []);

  const resolvedTheme: ResolvedTheme = shouldUseDarkClass(theme, systemDark) ? "dark" : "light";

  useLayoutEffect(() => {
    const root = document.documentElement;
    const paint = () => {
      root.classList.toggle("dark", resolvedTheme === "dark");
      root.style.colorScheme = resolvedTheme;
    };
    if (firstPaint.current || root.classList.contains("dark") === (resolvedTheme === "dark")) {
      paint();
    } else {
      withoutTransitions(paint);
    }
    firstPaint.current = false;
  }, [resolvedTheme]);

  const setTheme = useCallback((next: AppTheme) => setThemeState(normalizeTheme(next)), []);

  const value = useMemo<ThemeContextValue>(
    () => ({ theme, resolvedTheme, systemTheme: systemDark ? "dark" : "light", setTheme }),
    [theme, resolvedTheme, systemDark, setTheme],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/** Current theme. Outside the provider (isolated tests) it reads the <html> class. */
export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (ctx) return ctx;
  const dark = typeof document !== "undefined" && document.documentElement.classList.contains("dark");
  return {
    theme: "system",
    resolvedTheme: dark ? "dark" : "light",
    systemTheme: dark ? "dark" : "light",
    setTheme: () => {},
  };
}
