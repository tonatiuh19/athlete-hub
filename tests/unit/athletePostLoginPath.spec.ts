import { describe, expect, it } from "vitest";
import { athletePostLoginPath } from "@/utils/athletePostLoginPath";

describe("athletePostLoginPath", () => {
  it("routes claimToken to portal registrations", () => {
    expect(
      athletePostLoginPath({ search: "?claimToken=abc-123&from=%2Fportal" }),
    ).toBe("/portal/registrations?claimToken=abc-123");
  });

  it("honors from path under /portal when no claim token", () => {
    expect(athletePostLoginPath({ from: "/portal/passes" })).toBe("/portal/passes");
  });

  it("defaults to /portal", () => {
    expect(athletePostLoginPath({})).toBe("/portal");
  });

  it("ignores non-portal from paths", () => {
    expect(athletePostLoginPath({ from: "/events/foo" })).toBe("/portal");
  });
});

describe("athletePostLoginPath returnTo (expired-session modal)", () => {
  it("returns to a checkout under /events", () => {
    expect(
      athletePostLoginPath({ search: "?returnTo=%2Fevents%2Ffoo%2Fregister%3Fstep%3D3" }),
    ).toBe("/events/foo/register?step=3");
  });
  it("rejects protocol-relative and auth-flow paths", () => {
    expect(athletePostLoginPath({ search: "?returnTo=%2F%2Fevil.com" })).toBe("/portal");
    expect(athletePostLoginPath({ search: "?returnTo=%2Flogin" })).toBe("/portal");
  });
  it("rejects backslash and control-character tricks (browsers read /\\ as //)", () => {
    expect(athletePostLoginPath({ search: "?returnTo=%2F%5Cevil.com" })).toBe("/portal");
    expect(athletePostLoginPath({ search: "?returnTo=%2F%09%2Fevil.com" })).toBe("/portal");
    expect(athletePostLoginPath({ search: "?returnTo=%2Fevents%2Fa%5Cb" })).toBe("/portal");
  });
});
