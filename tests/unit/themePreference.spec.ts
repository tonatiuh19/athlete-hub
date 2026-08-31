import { describe, expect, it } from "vitest";
import {
  nextAppTheme,
  resolveEventPreviewScheme,
  resolveThemeAuthContext,
  readEventPreviewSchemeFromDocument,
} from "@shared/themePreference";

describe("resolveThemeAuthContext", () => {
  const both = {
    athleteToken: "a",
    staffToken: "s",
    staffRole: "organizer" as const,
  };

  it("uses staff on staff routes", () => {
    expect(
      resolveThemeAuthContext({ pathname: "/staff/events", ...both }),
    ).toBe("staff");
    expect(
      resolveThemeAuthContext({ pathname: "/admin/settings", ...both }),
    ).toBe("staff");
  });

  it("uses athlete on portal routes", () => {
    expect(
      resolveThemeAuthContext({ pathname: "/portal/registrations", ...both }),
    ).toBe("athlete");
  });

  it("prefers athlete on public routes when both sessions exist", () => {
    expect(resolveThemeAuthContext({ pathname: "/events", ...both })).toBe(
      "athlete",
    );
    expect(resolveThemeAuthContext({ pathname: "/", ...both })).toBe("athlete");
  });

  it("returns guest without tokens", () => {
    expect(
      resolveThemeAuthContext({
        pathname: "/events",
        athleteToken: null,
        staffToken: null,
        staffRole: null,
      }),
    ).toBe("guest");
  });

  it("uses staff alone on public routes", () => {
    expect(
      resolveThemeAuthContext({
        pathname: "/",
        athleteToken: null,
        staffToken: "s",
        staffRole: "admin",
      }),
    ).toBe("staff");
  });
});

describe("nextAppTheme", () => {
  it("cycles light → dark → system → light", () => {
    expect(nextAppTheme("light")).toBe("dark");
    expect(nextAppTheme("dark")).toBe("system");
    expect(nextAppTheme("system")).toBe("light");
  });
});

describe("resolveEventPreviewScheme", () => {
  it("maps resolved portal theme to preview scheme", () => {
    expect(resolveEventPreviewScheme("dark")).toBe("dark");
    expect(resolveEventPreviewScheme("light")).toBe("light");
    expect(resolveEventPreviewScheme("system")).toBe("light");
    expect(resolveEventPreviewScheme(undefined)).toBe("light");
  });
});
