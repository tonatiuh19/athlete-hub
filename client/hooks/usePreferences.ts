import { useCallback, useState } from "react";
import { useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { normalizeLocale, type AppLocale } from "@shared/i18n";
import type { AppTheme } from "@shared/theme";
import { isAppLocale, isAppTheme, resolvePrefRealm, writePref, type PrefRealm } from "@shared/preferences";
import { useTheme } from "@/components/ThemeProvider";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  setAthletePreferredLanguage,
  setAthletePreferredTheme,
  updateAthleteLanguage,
  updateAthleteTheme,
} from "@/store/slices/athleteAuthSlice";
import {
  setStaffPreferredLanguage,
  setStaffPreferredTheme,
  updateStaffLanguage,
  updateStaffTheme,
} from "@/store/slices/staffAuthSlice";

/** Which account owns preferences on the current route. */
export function usePrefRealm(): PrefRealm {
  const { pathname } = useLocation();
  const athleteToken = useAppSelector((s) => s.athleteAuth.token);
  const staffToken = useAppSelector((s) => s.staffAuth.token);
  const staffRole = useAppSelector((s) => s.staffAuth.role);
  return resolvePrefRealm({ pathname, athleteToken, staffToken, staffRole });
}

/**
 * Latest-request counters shared by every control on the page: a failed save only rolls back
 * when no newer change was made in the meantime (rapid clicks never revert to stale values).
 */
const latest = { theme: 0, lang: 0 };

/** Test hook: reset request counters between specs. */
export function __resetPreferenceCounters() {
  latest.theme = 0;
  latest.lang = 0;
}

/**
 * The only write path for language + theme. Applies instantly (optimistic), caches for this
 * realm (which other tabs pick up via the storage event), and saves to the signed-in account;
 * on failure it rolls back everything and shows a toast.
 */
export function usePreferences() {
  const { t, i18n } = useTranslation();
  const dispatch = useAppDispatch();
  const realm = usePrefRealm();
  const { theme, resolvedTheme, setTheme } = useTheme();
  const staffRole = useAppSelector((s) => s.staffAuth.role);
  const [savingTheme, setSavingTheme] = useState(false);
  const [savingLang, setSavingLang] = useState(false);
  const locale = normalizeLocale(i18n.language);

  const setThemePref = useCallback(
    async (next: AppTheme): Promise<boolean> => {
      if (!isAppTheme(next) || next === theme) return true;
      const previous = theme;
      const id = ++latest.theme;
      const apply = (value: AppTheme) => {
        setTheme(value);
        writePref(realm, "theme", value);
        if (realm === "athlete") dispatch(setAthletePreferredTheme(value));
        if (realm === "staff") dispatch(setStaffPreferredTheme(value));
      };
      apply(next);
      if (realm === "guest" || (realm === "staff" && !staffRole)) return true;

      setSavingTheme(true);
      const result =
        realm === "athlete"
          ? await dispatch(updateAthleteTheme(next))
          : await dispatch(updateStaffTheme({ theme: next, role: staffRole! }));
      if (id === latest.theme) setSavingTheme(false);
      const failed = updateAthleteTheme.rejected.match(result) || updateStaffTheme.rejected.match(result);
      if (failed && id === latest.theme) {
        apply(previous);
        toast.error(t("preferences.saveFailed"));
        return false;
      }
      return !failed;
    },
    [dispatch, realm, setTheme, staffRole, t, theme],
  );

  const setLocalePref = useCallback(
    async (next: AppLocale): Promise<boolean> => {
      if (!isAppLocale(next) || next === locale) return true;
      const previous = locale;
      const id = ++latest.lang;
      const apply = async (value: AppLocale) => {
        writePref(realm, "lang", value);
        if (realm === "athlete") dispatch(setAthletePreferredLanguage(value));
        if (realm === "staff") dispatch(setStaffPreferredLanguage(value));
        await i18n.changeLanguage(value);
      };
      await apply(next);
      if (realm === "guest" || (realm === "staff" && !staffRole)) return true;

      setSavingLang(true);
      const result =
        realm === "athlete"
          ? await dispatch(updateAthleteLanguage(next))
          : await dispatch(updateStaffLanguage({ locale: next, role: staffRole! }));
      if (id === latest.lang) setSavingLang(false);
      const failed =
        updateAthleteLanguage.rejected.match(result) || updateStaffLanguage.rejected.match(result);
      if (failed && id === latest.lang) {
        await apply(previous);
        toast.error(t("preferences.saveFailed"));
        return false;
      }
      return !failed;
    },
    [dispatch, i18n, locale, realm, staffRole, t],
  );

  return {
    realm,
    theme,
    resolvedTheme,
    locale,
    setThemePref,
    setLocalePref,
    savingTheme,
    savingLang,
  };
}
