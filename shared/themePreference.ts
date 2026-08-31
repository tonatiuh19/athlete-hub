import { normalizeTheme, type AppTheme } from "@shared/theme";

export type ThemeAuthContext = "guest" | "athlete" | "staff";

const THEME_CYCLE: AppTheme[] = ["light", "dark", "system"];

export interface ThemeAuthInput {
  pathname: string;
  athleteToken: string | null | undefined;
  staffToken: string | null | undefined;
  staffRole: string | null | undefined;
}

/**
 * Which account owns theme preference for the current route.
 * Public routes prefer athlete when both sessions exist (organizer browsing as athlete).
 */
export function resolveThemeAuthContext(input: ThemeAuthInput): ThemeAuthContext {
  const { pathname, athleteToken, staffToken, staffRole } = input;

  if (pathname.startsWith("/staff") || pathname.startsWith("/admin")) {
    return staffToken && staffRole ? "staff" : "guest";
  }

  if (pathname.startsWith("/portal")) {
    return athleteToken ? "athlete" : "guest";
  }

  if (athleteToken) return "athlete";
  if (staffToken && staffRole) return "staff";
  return "guest";
}

export function nextAppTheme(current: AppTheme | string | null | undefined): AppTheme {
  const normalized = normalizeTheme(current ?? undefined);
  const index = THEME_CYCLE.indexOf(normalized);
  return THEME_CYCLE[(index + 1) % THEME_CYCLE.length];
}

export type EventPreviewColorScheme = "light" | "dark";

/** Initial athlete-page preview scheme from resolved portal/html theme. */
export function resolveEventPreviewScheme(
  resolvedTheme: string | null | undefined,
): EventPreviewColorScheme {
  return resolvedTheme === "dark" ? "dark" : "light";
}

export function readEventPreviewSchemeFromDocument(): EventPreviewColorScheme {
  if (typeof document === "undefined") return "light";
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}
