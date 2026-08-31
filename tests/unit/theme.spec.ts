import { describe, expect, it } from "vitest";
import { normalizeTheme, shouldUseDarkHtmlClass } from "@shared/theme";
import { nextAppTheme, resolveThemeAuthContext } from "@shared/themePreference";

describe("normalizeTheme", () => {
  it("accepts light/dark/system", () => {
    expect(normalizeTheme("light")).toBe("light");
    expect(normalizeTheme("dark")).toBe("dark");
    expect(normalizeTheme("system")).toBe("system");
  });

  it("defaults unknown/empty to system", () => {
    expect(normalizeTheme(null)).toBe("system");
    expect(normalizeTheme("")).toBe("system");
    expect(normalizeTheme("blue")).toBe("system");
  });
});

describe("shouldUseDarkHtmlClass", () => {
  it("honors explicit light and dark storage", () => {
    expect(shouldUseDarkHtmlClass("light", true)).toBe(false);
    expect(shouldUseDarkHtmlClass("light", false)).toBe(false);
    expect(shouldUseDarkHtmlClass("dark", false)).toBe(true);
  });

  it("follows system preference when stored theme is system or missing", () => {
    expect(shouldUseDarkHtmlClass("system", true)).toBe(true);
    expect(shouldUseDarkHtmlClass("system", false)).toBe(false);
    expect(shouldUseDarkHtmlClass(null, true)).toBe(true);
    expect(shouldUseDarkHtmlClass(null, false)).toBe(false);
  });
});

describe("themePreference integration smoke", () => {
  it("resolves athlete on public when dual session", () => {
    expect(
      resolveThemeAuthContext({
        pathname: "/events",
        athleteToken: "a",
        staffToken: "s",
        staffRole: "organizer",
      }),
    ).toBe("athlete");
    expect(nextAppTheme("dark")).toBe("system");
  });
});
