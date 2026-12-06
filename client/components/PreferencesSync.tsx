import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { detectBrowserLocale, normalizeLocale } from "@shared/i18n";
import {
  isAppLocale,
  isAppTheme,
  parsePrefStorageKey,
  resolveEffectivePref,
  writePref,
} from "@shared/preferences";
import { useTheme } from "@/components/ThemeProvider";
import { usePrefRealm } from "@/hooks/usePreferences";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  setAthletePreferredLanguage,
  setAthletePreferredTheme,
} from "@/store/slices/athleteAuthSlice";
import {
  setStaffPreferredLanguage,
  setStaffPreferredTheme,
} from "@/store/slices/staffAuthSlice";

/**
 * Keeps the painted theme + UI language equal to the effective preference of the account that
 * owns the current route (account value → realm cache → device → browser/system), and mirrors
 * changes made in other tabs instantly (storage events). Mount once inside the Router.
 */
export default function PreferencesSync() {
  const { i18n } = useTranslation();
  const dispatch = useAppDispatch();
  const { setTheme } = useTheme();
  const realm = usePrefRealm();
  const athleteUser = useAppSelector((s) => s.athleteAuth.user);
  const staffUser = useAppSelector((s) => s.staffAuth.user);
  const [storageTick, setStorageTick] = useState(0);

  const account = realm === "athlete" ? athleteUser : realm === "staff" ? staffUser : null;
  const accountTheme = account?.preferredTheme ?? null;
  const accountLang = account?.preferredLanguage ?? null;

  // Another tab changed a preference: adopt it (and keep the in-memory account copy in step,
  // otherwise this tab's stale account value would win and revert it).
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      const parsed = parsePrefStorageKey(e.key);
      if (!parsed) return;
      const value = e.newValue?.trim().toLowerCase() ?? null;
      if (parsed.realm === "athlete" && value) {
        if (parsed.kind === "theme" && isAppTheme(value)) dispatch(setAthletePreferredTheme(value));
        if (parsed.kind === "lang" && isAppLocale(value)) dispatch(setAthletePreferredLanguage(value));
      }
      if (parsed.realm === "staff" && value) {
        if (parsed.kind === "theme" && isAppTheme(value)) dispatch(setStaffPreferredTheme(value));
        if (parsed.kind === "lang" && isAppLocale(value)) dispatch(setStaffPreferredLanguage(value));
      }
      setStorageTick((n) => n + 1);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [dispatch]);

  useEffect(() => {
    const next = resolveEffectivePref({ realm, kind: "theme", accountValue: accountTheme, fallback: "system" });
    // Cache the account value so the next first paint (and index.html) is already right.
    if (realm !== "guest" && isAppTheme(accountTheme)) writePref(realm, "theme", next);
    setTheme(next);
  }, [realm, accountTheme, storageTick, setTheme]);

  useEffect(() => {
    const next = resolveEffectivePref({
      realm,
      kind: "lang",
      accountValue: accountLang,
      fallback: detectBrowserLocale(),
    });
    if (realm !== "guest" && isAppLocale(accountLang)) writePref(realm, "lang", next);
    if (normalizeLocale(i18n.language) !== next) void i18n.changeLanguage(next);
  }, [realm, accountLang, storageTick, i18n]);

  return null;
}
