import { useCallback } from "react";
import { useTheme } from "next-themes";
import { useLocation } from "react-router-dom";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { updateAthleteTheme } from "@/store/slices/athleteAuthSlice";
import { updateStaffTheme } from "@/store/slices/staffAuthSlice";
import { normalizeTheme, type AppTheme } from "@shared/theme";
import { resolveThemeAuthContext } from "@shared/themePreference";

/** Persist theme to the active account (route-aware). Rolls back UI on PATCH failure. */
export function useThemePersistence() {
  const dispatch = useAppDispatch();
  const { pathname } = useLocation();
  const { setTheme, theme } = useTheme();
  const athleteToken = useAppSelector((s) => s.athleteAuth.token);
  const staffToken = useAppSelector((s) => s.staffAuth.token);
  const staffRole = useAppSelector((s) => s.staffAuth.role);

  return useCallback(
    (next: AppTheme) => {
      const normalized = normalizeTheme(next);
      const previous = normalizeTheme(theme ?? undefined);
      const context = resolveThemeAuthContext({
        pathname,
        athleteToken,
        staffToken,
        staffRole,
      });

      setTheme(normalized);

      if (context === "guest") return;

      void (async () => {
        try {
          if (context === "staff" && staffRole) {
            const result = await dispatch(
              updateStaffTheme({ theme: normalized, role: staffRole }),
            );
            if (updateStaffTheme.rejected.match(result)) {
              setTheme(previous);
            }
            return;
          }

          if (context === "athlete") {
            const result = await dispatch(updateAthleteTheme(normalized));
            if (updateAthleteTheme.rejected.match(result)) {
              setTheme(previous);
            }
          }
        } catch {
          setTheme(previous);
        }
      })();
    },
    [
      dispatch,
      pathname,
      athleteToken,
      staffToken,
      staffRole,
      setTheme,
      theme,
    ],
  );
}
