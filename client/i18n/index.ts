import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import {
  DEFAULT_LOCALE,
  LOCALE_HTML_LANG,
  normalizeLocale,
  SUPPORTED_LOCALES,
} from "@shared/i18n";
import { bootPrefRealm, migrateLegacyPrefs, resolveEffectivePref } from "@shared/preferences";
import { fallbackLocaleFor, urlLocaleOverride } from "./localeDefaults";
import es from "./locales/es.json";
import en from "./locales/en.json";

/**
 * First-paint language: cached preference for the realm of this URL (athlete/staff/guest),
 * else the browser's preferred supported language. The signed-in account's value is applied
 * later by PreferencesSync once the session hydrates. Writes happen only through
 * usePreferences (never from i18n events), so nothing here can clobber another realm.
 */
function initialLocale() {
  migrateLegacyPrefs();
  const pathname = typeof window !== "undefined" ? window.location.pathname : "/";
  const fromUrl = urlLocaleOverride();
  if (fromUrl) return fromUrl;
  const realm = bootPrefRealm(pathname);
  return resolveEffectivePref({ realm, kind: "lang", fallback: fallbackLocaleFor(realm) });
}

void i18n.use(initReactI18next).init({
  resources: {
    es: { translation: es },
    en: { translation: en },
  },
  lng: initialLocale(),
  fallbackLng: DEFAULT_LOCALE,
  supportedLngs: SUPPORTED_LOCALES,
  interpolation: { escapeValue: false },
  initAsync: false,
});

/** No DOM when slices (which localize errors) load in node tests or prerender. */
function syncHtmlLang(lng: string) {
  if (typeof document === "undefined") return;
  document.documentElement.lang = LOCALE_HTML_LANG[normalizeLocale(lng)];
}

i18n.on("languageChanged", syncHtmlLang);
syncHtmlLang(i18n.language);

export default i18n;
