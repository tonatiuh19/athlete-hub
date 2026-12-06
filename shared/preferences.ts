/**
 * Language + theme preference core (pure, storage-injectable, node-safe).
 *
 * Model: three realms keep independent preferences —
 *   guest   → this device when nobody is signed in (also the fallback for other realms)
 *   athlete → athlete account (public + /portal pages when an athlete session exists)
 *   staff   → organizer/admin account (/staff, /admin pages)
 * The account value (DB) always wins; localStorage only caches it so the first paint is right.
 *
 * Storage keys: `triboo.pref.<realm>.<kind>` (kind = theme | lang). Writing one fires a
 * `storage` event in other tabs, which the client uses for instant cross-tab sync.
 */
import { DEFAULT_LOCALE, normalizeLocale, type AppLocale } from "./i18n.js";
import { DEFAULT_THEME, isAppTheme, normalizeTheme, type AppTheme } from "./theme.js";

export type PrefRealm = "guest" | "athlete" | "staff";
export type PrefKind = "theme" | "lang";
export type PrefValue<K extends PrefKind> = K extends "theme" ? AppTheme : AppLocale;

export const PREF_REALMS: PrefRealm[] = ["guest", "athlete", "staff"];
export const PREF_KEY_PREFIX = "triboo.pref.";

/** Must match client/lib/api.ts token keys (index.html boot script reads them too). */
export const ATHLETE_TOKEN_KEY = "athlete_hub_athlete_token";
export const STAFF_TOKEN_KEY = "athlete_hub_staff_token";
export const STAFF_ROLE_KEY = "athlete_hub_staff_role";

/** Legacy keys migrated (then removed) by `migrateLegacyPrefs`. */
export const LEGACY_LOCALE_KEY = "athlete_hub_locale";
export const LEGACY_THEME_KEY = "triboo-theme";
export const LEGACY_THEME_ATHLETE_KEY = "triboo-theme:athlete";
export const LEGACY_THEME_STAFF_KEY = "triboo-theme:staff";
export const LEGACY_THEME_TAB_PREFIX = "triboo-theme:tab:";
export const LEGACY_TAB_ID_SESSION_KEY = "triboo-theme-tab-id";
export const PREFS_MIGRATED_KEY = "triboo.pref.migrated";

/** Minimal Storage surface so tests can inject an in-memory store. */
export interface PrefStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  readonly length: number;
  key(index: number): string | null;
}

export function isAppLocale(value: unknown): value is AppLocale {
  return value === "es" || value === "en";
}

/** Browser localStorage, or null when unavailable (SSR, sandboxed iframes, blocked cookies). */
export function defaultPrefStorage(): PrefStorage | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function prefStorageKey(realm: PrefRealm, kind: PrefKind): string {
  return `${PREF_KEY_PREFIX}${realm}.${kind}`;
}

/** Parses a storage key back to realm/kind (cross-tab `storage` events); null for other keys. */
export function parsePrefStorageKey(key: string | null): { realm: PrefRealm; kind: PrefKind } | null {
  if (!key || !key.startsWith(PREF_KEY_PREFIX)) return null;
  const [realm, kind, ...rest] = key.slice(PREF_KEY_PREFIX.length).split(".");
  if (rest.length > 0) return null;
  if (!PREF_REALMS.includes(realm as PrefRealm)) return null;
  if (kind !== "theme" && kind !== "lang") return null;
  return { realm: realm as PrefRealm, kind };
}

function validate<K extends PrefKind>(kind: K, raw: string | null): PrefValue<K> | null {
  if (raw == null) return null;
  const v = raw.trim().toLowerCase();
  if (kind === "theme") return (isAppTheme(v) ? v : null) as PrefValue<K> | null;
  return (isAppLocale(v) ? v : null) as PrefValue<K> | null;
}

/** Stored value for exactly this realm (invalid / missing → null). Never throws. */
export function readRealmPref<K extends PrefKind>(
  realm: PrefRealm,
  kind: K,
  storage: PrefStorage | null = defaultPrefStorage(),
): PrefValue<K> | null {
  if (!storage) return null;
  try {
    return validate(kind, storage.getItem(prefStorageKey(realm, kind)));
  } catch {
    return null;
  }
}

/** Realm value, falling back to the device (guest) value for signed-in realms. */
export function readPref<K extends PrefKind>(
  realm: PrefRealm,
  kind: K,
  storage: PrefStorage | null = defaultPrefStorage(),
): PrefValue<K> | null {
  return readRealmPref(realm, kind, storage) ?? (realm === "guest" ? null : readRealmPref("guest", kind, storage));
}

/** Writes a validated value; returns false when storage is unavailable or full. */
export function writePref<K extends PrefKind>(
  realm: PrefRealm,
  kind: K,
  value: PrefValue<K>,
  storage: PrefStorage | null = defaultPrefStorage(),
): boolean {
  if (!storage) return false;
  const clean = kind === "theme" ? normalizeTheme(value) : normalizeLocale(value);
  try {
    const key = prefStorageKey(realm, kind);
    // Skip identical writes so other tabs don't get no-op storage events.
    if (storage.getItem(key) !== clean) storage.setItem(key, clean);
    return true;
  } catch {
    return false;
  }
}

/**
 * One-time move from the old keys (athlete_hub_locale, triboo-theme[:athlete|:staff]) and
 * cleanup of the leaked per-tab `triboo-theme:tab:<uuid>` keys. Idempotent; never throws.
 */
export function migrateLegacyPrefs(storage: PrefStorage | null = defaultPrefStorage()): void {
  if (!storage) return;
  try {
    if (storage.getItem(PREFS_MIGRATED_KEY) === "1") return;
    const move = (legacyKey: string, realm: PrefRealm, kind: PrefKind) => {
      const raw = storage.getItem(legacyKey);
      const value = validate(kind, raw) ?? (kind === "lang" && raw ? normalizeLocale(raw) : null);
      if (value && readRealmPref(realm, kind, storage) == null) {
        // Keep the legacy value if the copy failed (quota) so the next load can retry.
        if (!writePref(realm, kind, value as PrefValue<typeof kind>, storage)) return;
      }
      storage.removeItem(legacyKey);
    };
    move(LEGACY_LOCALE_KEY, "guest", "lang");
    move(LEGACY_THEME_KEY, "guest", "theme");
    move(LEGACY_THEME_ATHLETE_KEY, "athlete", "theme");
    move(LEGACY_THEME_STAFF_KEY, "staff", "theme");
    const tabKeys: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i);
      if (k && k.startsWith(LEGACY_THEME_TAB_PREFIX)) tabKeys.push(k);
    }
    tabKeys.forEach((k) => storage.removeItem(k));
    storage.setItem(PREFS_MIGRATED_KEY, "1");
  } catch {
    /* storage blocked mid-way — retried next load */
  }
}

export interface PrefRealmInput {
  pathname: string;
  athleteToken: string | null | undefined;
  staffToken: string | null | undefined;
  staffRole: string | null | undefined;
}

/**
 * Which account owns preferences on this route.
 * /staff & /admin → staff (guest if no staff session); /portal → athlete (guest if none);
 * public pages → athlete when signed in, else staff, else guest.
 */
export function resolvePrefRealm(input: PrefRealmInput): PrefRealm {
  const { pathname, athleteToken, staffToken, staffRole } = input;
  const hasStaff = Boolean(staffToken && staffRole);
  if (pathname.startsWith("/staff") || pathname.startsWith("/admin")) return hasStaff ? "staff" : "guest";
  if (pathname.startsWith("/portal")) return athleteToken ? "athlete" : "guest";
  if (athleteToken) return "athlete";
  if (hasStaff) return "staff";
  return "guest";
}

/** Realm for the current page from localStorage tokens (boot / before Redux hydrates). */
export function bootPrefRealm(
  pathname: string,
  storage: PrefStorage | null = defaultPrefStorage(),
): PrefRealm {
  const get = (k: string) => {
    try {
      return storage?.getItem(k) ?? null;
    } catch {
      return null;
    }
  };
  return resolvePrefRealm({
    pathname,
    athleteToken: get(ATHLETE_TOKEN_KEY),
    staffToken: get(STAFF_TOKEN_KEY),
    staffRole: get(STAFF_ROLE_KEY),
  });
}

/**
 * Effective preference: account value (if signed in and loaded) → cached realm value →
 * device value → `fallback` (browser language / "system").
 */
export function resolveEffectivePref<K extends PrefKind>(opts: {
  realm: PrefRealm;
  kind: K;
  accountValue?: string | null;
  fallback: PrefValue<K>;
  storage?: PrefStorage | null;
}): PrefValue<K> {
  const { realm, kind, accountValue, fallback } = opts;
  const storage = opts.storage === undefined ? defaultPrefStorage() : opts.storage;
  if (realm !== "guest") {
    const account = validate(kind, accountValue ?? null);
    if (account) return account;
  }
  return readPref(realm, kind, storage) ?? fallback;
}

/** Same rule as index.html's boot script — keep them in sync (covered by tests). */
export function shouldUseDarkClass(theme: AppTheme | null, prefersDark: boolean): boolean {
  return theme === "dark" || ((theme === "system" || theme == null) && prefersDark);
}

/** Locale to send on auth bodies: realm cache → device; undefined lets Accept-Language win. */
export function explicitRealmLocale(
  realm: Exclude<PrefRealm, "guest">,
  storage: PrefStorage | null = defaultPrefStorage(),
): AppLocale | undefined {
  return readPref(realm, "lang", storage) ?? undefined;
}

/** Theme to seed new athlete accounts with (never the staff console preference). */
export function explicitAthleteTheme(
  storage: PrefStorage | null = defaultPrefStorage(),
): AppTheme | undefined {
  return readPref("athlete", "theme", storage) ?? undefined;
}

export { DEFAULT_LOCALE, DEFAULT_THEME, isAppTheme };

export type PreferencesPatchResult =
  | { ok: true; locale: AppLocale | null; theme: AppTheme | null }
  | {
      ok: false;
      error:
        | "preferred_language_or_theme_required"
        | "preferred_language_invalid"
        | "preferred_theme_invalid";
    };

/**
 * Strict validation for PATCH …/preferences bodies. Unknown values are rejected (400) instead
 * of silently coerced to a default — a typo must never overwrite a user's real preference.
 */
export function parsePreferencesPatch(body: unknown): PreferencesPatchResult {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const rawLang = b.preferred_language;
  const rawTheme = b.preferred_theme;
  if (rawLang === undefined && rawTheme === undefined) {
    return { ok: false, error: "preferred_language_or_theme_required" };
  }
  let locale: AppLocale | null = null;
  if (rawLang !== undefined) {
    const v = typeof rawLang === "string" ? rawLang.trim().toLowerCase() : "";
    if (!isAppLocale(v)) return { ok: false, error: "preferred_language_invalid" };
    locale = v;
  }
  let theme: AppTheme | null = null;
  if (rawTheme !== undefined) {
    const v = typeof rawTheme === "string" ? rawTheme.trim().toLowerCase() : "";
    if (!isAppTheme(v)) return { ok: false, error: "preferred_theme_invalid" };
    theme = v;
  }
  return { ok: true, locale, theme };
}
