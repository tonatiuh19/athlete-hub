import { useEffect } from "react";
import { useTheme } from "next-themes";
import { useLocation } from "react-router-dom";
import { useAppSelector } from "@/store/hooks";
import { normalizeTheme } from "@shared/theme";
import { resolveThemeAuthContext } from "@shared/themePreference";

/**
 * Applies signed-in athlete/staff `preferred_theme` to next-themes.
 * Route-aware: staff on /staff/*, athlete elsewhere (including public pages).
 */
export default function ThemePreferenceSync() {
  const { setTheme } = useTheme();
  const { pathname } = useLocation();
  const athleteUser = useAppSelector((s) => s.athleteAuth.user);
  const athleteToken = useAppSelector((s) => s.athleteAuth.token);
  const staffUser = useAppSelector((s) => s.staffAuth.user);
  const staffToken = useAppSelector((s) => s.staffAuth.token);
  const staffRole = useAppSelector((s) => s.staffAuth.role);

  useEffect(() => {
    const context = resolveThemeAuthContext({
      pathname,
      athleteToken,
      staffToken,
      staffRole,
    });

    const preferredTheme =
      context === "staff"
        ? staffUser?.preferredTheme
        : context === "athlete"
          ? athleteUser?.preferredTheme
          : null;

    if (!preferredTheme) return;
    setTheme(normalizeTheme(preferredTheme));
  }, [
    pathname,
    athleteToken,
    athleteUser?.preferredTheme,
    staffToken,
    staffRole,
    staffUser?.preferredTheme,
    setTheme,
  ]);

  return null;
}
