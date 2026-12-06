import { DEFAULT_LOCALE, detectBrowserLocale, type AppLocale } from "@shared/i18n";
import type { PrefRealm } from "@shared/preferences";

/** Explicit ?lang=en|es in the URL (hreflang alternates, shared links) — always wins. */
export function urlLocaleOverride(): AppLocale | null {
  if (typeof window === "undefined") return null;
  const lang = new URLSearchParams(window.location.search).get("lang");
  return lang === "en" || lang === "es" ? lang : null;
}

/**
 * Language when nothing is stored: the public site defaults to Spanish (es-MX), the indexed
 * language the server-rendered <head> describes; signed-in portals keep the browser's language.
 */
export function fallbackLocaleFor(realm: PrefRealm): AppLocale {
  return realm === "guest" ? DEFAULT_LOCALE : detectBrowserLocale();
}
