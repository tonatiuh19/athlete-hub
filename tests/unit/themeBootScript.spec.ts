import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import {
  bootPrefRealm,
  readPref,
  shouldUseDarkClass,
  type PrefStorage,
} from "@shared/preferences";

/**
 * index.html paints the theme before React loads. Its inline script must give the same answer
 * as shared/preferences.ts for every realm / storage / OS combination (no flash, no drift).
 */
const html = readFileSync(path.resolve(__dirname, "../../index.html"), "utf8");
const script = html.match(/<script id="theme-boot">([\s\S]*?)<\/script>/)?.[1] ?? "";

const LEGACY: Record<string, string> = {
  guest: "triboo-theme",
  athlete: "triboo-theme:athlete",
  staff: "triboo-theme:staff",
};

function storage(init: Record<string, string>): PrefStorage {
  const map = new Map(Object.entries(init));
  return {
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i] ?? null,
  };
}

function runBoot(pathname: string, init: Record<string, string>, prefersDark: boolean) {
  const classes = new Set<string>();
  const style: Record<string, string> = {};
  const ctx = {
    location: { pathname },
    document: {
      documentElement: {
        classList: { toggle: (c: string, on: boolean) => (on ? classes.add(c) : classes.delete(c)) },
        style,
      },
    },
    window: {} as Record<string, unknown>,
  };
  ctx.window.localStorage = storage(init);
  ctx.window.matchMedia = () => ({ matches: prefersDark });
  vm.runInNewContext(script, ctx);
  return { dark: classes.has("dark"), colorScheme: style.colorScheme };
}

function expected(pathname: string, init: Record<string, string>, prefersDark: boolean) {
  const s = storage(init);
  const realm = bootPrefRealm(pathname, s);
  const valid = (v: string | null) => (v === "light" || v === "dark" || v === "system" ? v : null);
  const theme =
    readPref(realm, "theme", s) ?? valid(s.getItem(LEGACY[realm])) ?? valid(s.getItem("triboo-theme"));
  return shouldUseDarkClass(theme, prefersDark);
}

const paths = ["/", "/events/x", "/portal", "/staff/events", "/admin", "/login"];
const tokenSets: Record<string, string>[] = [
  {},
  { athlete_hub_athlete_token: "a" },
  { athlete_hub_staff_token: "s", athlete_hub_staff_role: "organizer" },
  { athlete_hub_staff_token: "s" }, // role missing → not a staff session
  { athlete_hub_athlete_token: "a", athlete_hub_staff_token: "s", athlete_hub_staff_role: "admin" },
];
const prefSets: Record<string, string>[] = [
  {},
  { "triboo.pref.guest.theme": "dark" },
  { "triboo.pref.athlete.theme": "light", "triboo.pref.guest.theme": "dark" },
  { "triboo.pref.staff.theme": "dark", "triboo.pref.athlete.theme": "light" },
  { "triboo.pref.guest.theme": "system" },
  { "triboo.pref.guest.theme": "neon" }, // invalid → treated as unset
  { "triboo-theme": "dark" }, // legacy, before migration ran
  { "triboo-theme:staff": "light", "triboo-theme": "dark" },
];

describe("index.html theme boot script", () => {
  it("is present", () => {
    expect(script.length).toBeGreaterThan(100);
  });

  for (const p of paths) {
    for (const tokens of tokenSets) {
      for (const prefs of prefSets) {
        for (const prefersDark of [false, true]) {
          it(`${p} ${JSON.stringify(tokens)} ${JSON.stringify(prefs)} osDark=${prefersDark}`, () => {
            const init = { ...tokens, ...prefs };
            const got = runBoot(p, init, prefersDark);
            expect(got.dark).toBe(expected(p, init, prefersDark));
            expect(got.colorScheme).toBe(got.dark ? "dark" : "light");
          });
        }
      }
    }
  }

  it("never throws when storage is blocked", () => {
    const ctx = {
      location: { pathname: "/" },
      document: { documentElement: { classList: { toggle: () => true }, style: {} } },
      window: {
        get localStorage(): never {
          throw new Error("SecurityError");
        },
      },
    };
    expect(() => vm.runInNewContext(script, ctx)).not.toThrow();
  });
});
