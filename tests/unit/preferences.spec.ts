import { describe, expect, it, vi } from "vitest";
import {
  ATHLETE_TOKEN_KEY,
  LEGACY_LOCALE_KEY,
  LEGACY_TAB_ID_SESSION_KEY,
  LEGACY_THEME_ATHLETE_KEY,
  LEGACY_THEME_KEY,
  LEGACY_THEME_STAFF_KEY,
  PREFS_MIGRATED_KEY,
  STAFF_ROLE_KEY,
  STAFF_TOKEN_KEY,
  bootPrefRealm,
  explicitAthleteTheme,
  explicitRealmLocale,
  migrateLegacyPrefs,
  parsePrefStorageKey,
  parsePreferencesPatch,
  prefStorageKey,
  readPref,
  readRealmPref,
  resolveEffectivePref,
  resolvePrefRealm,
  shouldUseDarkClass,
  writePref,
  type PrefStorage,
} from "@shared/preferences";
import { resolveEventPreviewScheme } from "@shared/themePreference";
import { detectBrowserLocale, normalizeLocale } from "@shared/i18n";
import { normalizeTheme } from "@shared/theme";

/** In-memory Storage with optional failure injection. */
function memStorage(init: Record<string, string> = {}, opts: { failWrites?: boolean; failReads?: boolean } = {}) {
  const map = new Map(Object.entries(init));
  const s: PrefStorage & { map: Map<string, string> } = {
    map,
    getItem: (k) => {
      if (opts.failReads) throw new Error("SecurityError");
      return map.has(k) ? map.get(k)! : null;
    },
    setItem: (k, v) => {
      if (opts.failWrites) throw new Error("QuotaExceededError");
      map.set(k, String(v));
    },
    removeItem: (k) => {
      map.delete(k);
    },
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i] ?? null,
  };
  return s;
}

describe("storage keys", () => {
  it("builds and parses realm/kind keys", () => {
    expect(prefStorageKey("athlete", "theme")).toBe("triboo.pref.athlete.theme");
    expect(parsePrefStorageKey("triboo.pref.staff.lang")).toEqual({ realm: "staff", kind: "lang" });
    expect(parsePrefStorageKey("triboo.pref.guest.theme")).toEqual({ realm: "guest", kind: "theme" });
  });

  it.each([null, "", "triboo-theme", "triboo.pref.admin.theme", "triboo.pref.guest.font", "triboo.pref.guest.theme.x", "triboo.pref.migrated"])(
    "ignores unrelated key %s",
    (k) => {
      expect(parsePrefStorageKey(k)).toBeNull();
    },
  );
});

describe("read / write", () => {
  it("validates on read (garbage, casing, whitespace)", () => {
    const s = memStorage({
      "triboo.pref.guest.theme": " DARK ",
      "triboo.pref.guest.lang": "fr",
      "triboo.pref.athlete.theme": "purple",
    });
    expect(readRealmPref("guest", "theme", s)).toBe("dark");
    expect(readRealmPref("guest", "lang", s)).toBeNull();
    expect(readRealmPref("athlete", "theme", s)).toBeNull();
  });

  it("signed-in realms fall back to the device value; guest never falls back to accounts", () => {
    const s = memStorage({ "triboo.pref.guest.theme": "light", "triboo.pref.staff.lang": "en" });
    expect(readPref("athlete", "theme", s)).toBe("light");
    expect(readPref("staff", "lang", s)).toBe("en");
    expect(readPref("guest", "lang", s)).toBeNull();
  });

  it("realms are independent", () => {
    const s = memStorage();
    writePref("athlete", "theme", "light", s);
    writePref("staff", "theme", "dark", s);
    expect(readPref("athlete", "theme", s)).toBe("light");
    expect(readPref("staff", "theme", s)).toBe("dark");
    expect(readRealmPref("guest", "theme", s)).toBeNull();
  });

  it("skips identical writes (no no-op storage events for other tabs)", () => {
    const s = memStorage({ "triboo.pref.guest.lang": "en" });
    const spy = vi.spyOn(s, "setItem");
    expect(writePref("guest", "lang", "en", s)).toBe(true);
    expect(spy).not.toHaveBeenCalled();
  });

  it("never throws when storage is blocked or full", () => {
    expect(readPref("guest", "theme", memStorage({}, { failReads: true }))).toBeNull();
    expect(writePref("guest", "theme", "dark", memStorage({}, { failWrites: true }))).toBe(false);
    expect(writePref("guest", "theme", "dark", null)).toBe(false);
    expect(readPref("athlete", "lang", null)).toBeNull();
  });
});

describe("migrateLegacyPrefs", () => {
  it("moves legacy keys, removes leaked per-tab keys and marks done", () => {
    const s = memStorage({
      [LEGACY_LOCALE_KEY]: "en-US",
      [LEGACY_THEME_KEY]: "dark",
      [LEGACY_THEME_ATHLETE_KEY]: "light",
      [LEGACY_THEME_STAFF_KEY]: "system",
      "triboo-theme:tab:aaa": "dark",
      "triboo-theme:tab:bbb": "light",
      unrelated: "keep",
    });
    migrateLegacyPrefs(s);
    expect(readRealmPref("guest", "lang", s)).toBe("en");
    expect(readRealmPref("guest", "theme", s)).toBe("dark");
    expect(readRealmPref("athlete", "theme", s)).toBe("light");
    expect(readRealmPref("staff", "theme", s)).toBe("system");
    expect([...s.map.keys()].some((k) => k.startsWith("triboo-theme"))).toBe(false);
    expect(s.map.has(LEGACY_LOCALE_KEY)).toBe(false);
    expect(s.map.get("unrelated")).toBe("keep");
    expect(s.map.get(PREFS_MIGRATED_KEY)).toBe("1");
  });

  it("never overwrites a value already set in the new keys", () => {
    const s = memStorage({ [LEGACY_THEME_KEY]: "dark", "triboo.pref.guest.theme": "light" });
    migrateLegacyPrefs(s);
    expect(readRealmPref("guest", "theme", s)).toBe("light");
  });

  it("drops invalid legacy values", () => {
    const s = memStorage({ [LEGACY_THEME_KEY]: "neon", [LEGACY_LOCALE_KEY]: "" });
    migrateLegacyPrefs(s);
    expect(readRealmPref("guest", "theme", s)).toBeNull();
    expect(readRealmPref("guest", "lang", s)).toBeNull();
    expect(s.map.has(LEGACY_THEME_KEY)).toBe(false);
  });

  it("is idempotent and a no-op once migrated", () => {
    const s = memStorage({ [LEGACY_THEME_KEY]: "dark" });
    migrateLegacyPrefs(s);
    s.map.set(LEGACY_THEME_KEY, "light"); // re-created by an old cached bundle
    migrateLegacyPrefs(s);
    expect(readRealmPref("guest", "theme", s)).toBe("dark");
  });

  it("survives blocked storage and retries later", () => {
    expect(() => migrateLegacyPrefs(memStorage({}, { failReads: true }))).not.toThrow();
    const s = memStorage({ [LEGACY_THEME_KEY]: "dark" }, { failWrites: true });
    expect(() => migrateLegacyPrefs(s)).not.toThrow();
    expect(s.map.has(PREFS_MIGRATED_KEY)).toBe(false);
    expect(s.map.get(LEGACY_THEME_KEY)).toBe("dark"); // not lost when the copy failed
    expect(() => migrateLegacyPrefs(null)).not.toThrow();
  });

  it("documents the legacy session key name", () => {
    expect(LEGACY_TAB_ID_SESSION_KEY).toBe("triboo-theme-tab-id");
  });
});

describe("resolvePrefRealm", () => {
  const both = { athleteToken: "a", staffToken: "s", staffRole: "organizer" };
  const none = { athleteToken: null, staffToken: null, staffRole: null };

  it.each([
    ["/staff/events", both, "staff"],
    ["/admin/settings", both, "staff"],
    ["/staff/events", { ...none, athleteToken: "a" }, "guest"],
    ["/staff/login", { athleteToken: null, staffToken: "s", staffRole: null }, "guest"],
    ["/portal/registrations", both, "athlete"],
    ["/portal", { ...none, staffToken: "s", staffRole: "admin" }, "guest"],
    ["/events/foo", both, "athlete"],
    ["/", { ...none, staffToken: "s", staffRole: "admin" }, "staff"],
    ["/", none, "guest"],
    ["/staffing-agency", none, "guest"],
  ] as const)("%s → %s", (pathname, tokens, expected) => {
    expect(resolvePrefRealm({ pathname, ...tokens })).toBe(expected);
  });

  it("reads tokens from storage at boot", () => {
    const s = memStorage({ [STAFF_TOKEN_KEY]: "t", [STAFF_ROLE_KEY]: "admin" });
    expect(bootPrefRealm("/staff", s)).toBe("staff");
    expect(bootPrefRealm("/", s)).toBe("staff");
    s.map.set(ATHLETE_TOKEN_KEY, "a");
    expect(bootPrefRealm("/", s)).toBe("athlete");
    expect(bootPrefRealm("/", memStorage({}, { failReads: true }))).toBe("guest");
  });
});

describe("resolveEffectivePref priority", () => {
  const s = () =>
    memStorage({
      "triboo.pref.athlete.theme": "light",
      "triboo.pref.guest.theme": "dark",
      "triboo.pref.guest.lang": "en",
    });

  it("account value wins for signed-in realms", () => {
    expect(resolveEffectivePref({ realm: "athlete", kind: "theme", accountValue: "dark", fallback: "system", storage: s() })).toBe("dark");
  });

  it("ignores account values for guests and invalid account values", () => {
    expect(resolveEffectivePref({ realm: "guest", kind: "theme", accountValue: "light", fallback: "system", storage: s() })).toBe("dark");
    expect(resolveEffectivePref({ realm: "athlete", kind: "theme", accountValue: "neon", fallback: "system", storage: s() })).toBe("light");
  });

  it("realm cache → device → fallback", () => {
    expect(resolveEffectivePref({ realm: "athlete", kind: "theme", fallback: "system", storage: s() })).toBe("light");
    expect(resolveEffectivePref({ realm: "staff", kind: "theme", fallback: "system", storage: s() })).toBe("dark");
    expect(resolveEffectivePref({ realm: "staff", kind: "lang", fallback: "es", storage: s() })).toBe("en");
    expect(resolveEffectivePref({ realm: "staff", kind: "lang", fallback: "es", storage: memStorage() })).toBe("es");
    expect(resolveEffectivePref({ realm: "guest", kind: "theme", fallback: "system", storage: null })).toBe("system");
  });
});

describe("request seeding", () => {
  it("auth bodies use the realm cache, then device; staff theme never seeds athletes", () => {
    const st = memStorage({ "triboo.pref.staff.theme": "dark", "triboo.pref.staff.lang": "en" });
    expect(explicitAthleteTheme(st)).toBeUndefined();
    expect(explicitRealmLocale("staff", st)).toBe("en");
    expect(explicitRealmLocale("athlete", st)).toBeUndefined();
    st.map.set("triboo.pref.guest.theme", "light");
    expect(explicitAthleteTheme(st)).toBe("light");
  });
});

describe("parsePreferencesPatch (server validation)", () => {
  it.each([
    [{}, "preferred_language_or_theme_required"],
    [null, "preferred_language_or_theme_required"],
    ["es", "preferred_language_or_theme_required"],
    [{ preferred_language: "fr" }, "preferred_language_invalid"],
    [{ preferred_language: "" }, "preferred_language_invalid"],
    [{ preferred_language: 1 }, "preferred_language_invalid"],
    [{ preferred_language: null }, "preferred_language_invalid"],
    [{ preferred_theme: "neon" }, "preferred_theme_invalid"],
    [{ preferred_language: "es", preferred_theme: "blue" }, "preferred_theme_invalid"],
  ])("rejects %j", (body, error) => {
    expect(parsePreferencesPatch(body)).toEqual({ ok: false, error });
  });

  it("accepts and normalizes valid values", () => {
    expect(parsePreferencesPatch({ preferred_language: " EN " })).toEqual({ ok: true, locale: "en", theme: null });
    expect(parsePreferencesPatch({ preferred_theme: "Dark" })).toEqual({ ok: true, locale: null, theme: "dark" });
    expect(parsePreferencesPatch({ preferred_language: "es", preferred_theme: "system" })).toEqual({
      ok: true,
      locale: "es",
      theme: "system",
    });
  });
});

describe("helpers", () => {
  it("shouldUseDarkClass", () => {
    expect(shouldUseDarkClass("dark", false)).toBe(true);
    expect(shouldUseDarkClass("light", true)).toBe(false);
    expect(shouldUseDarkClass("system", true)).toBe(true);
    expect(shouldUseDarkClass("system", false)).toBe(false);
    expect(shouldUseDarkClass(null, true)).toBe(true);
  });

  it("normalizers default safely", () => {
    expect(normalizeTheme("x")).toBe("system");
    expect(normalizeTheme(undefined)).toBe("system");
    expect(normalizeLocale("pt-BR")).toBe("es");
    expect(normalizeLocale("en-GB")).toBe("en");
  });

  it("detectBrowserLocale walks navigator.languages for the first supported tag", () => {
    const orig = globalThis.navigator;
    const set = (languages: string[], language: string) =>
      Object.defineProperty(globalThis, "navigator", { value: { languages, language }, configurable: true });
    try {
      set(["fr-FR", "en-US", "es-MX"], "fr-FR");
      expect(detectBrowserLocale()).toBe("en");
      set(["de", "it"], "de");
      expect(detectBrowserLocale()).toBe("es");
      set([], "es-AR");
      expect(detectBrowserLocale()).toBe("es");
    } finally {
      Object.defineProperty(globalThis, "navigator", { value: orig, configurable: true });
    }
  });

  it("resolveEventPreviewScheme", () => {
    expect(resolveEventPreviewScheme("dark")).toBe("dark");
    expect(resolveEventPreviewScheme("system")).toBe("light");
    expect(resolveEventPreviewScheme(undefined)).toBe("light");
  });
});
