import { describe, expect, it } from "vitest";
import {
  archiveConfirmationMatches,
  evaluateArchiveImpact,
  organizerAccessBlock,
  organizerPublicSql,
} from "@shared/organizerStanding";

describe("organizerAccessBlock", () => {
  it.each([
    [{ status: "active" }, null],
    [{ status: "pending" }, null],
    [{ status: "ACTIVE" }, null],
    [{ status: "suspended" }, "organizer_suspended"],
    [{ status: "Inactive" }, "organizer_suspended"],
    [{ status: "active", deleted_at: new Date() }, "organizer_archived"],
    [{ status: "suspended", deleted_at: "2026-10-01" }, "organizer_archived"],
    [null, "organizer_archived"], // organizer row vanished → never let the team in
    [undefined, "organizer_archived"],
    [{ status: null }, null],
  ])("%j → %s", (row, expected) => {
    expect(organizerAccessBlock(row as never)).toBe(expected);
  });
});

describe("organizerPublicSql", () => {
  it("excludes archived and locked organizers for the given alias", () => {
    expect(organizerPublicSql("ov")).toBe("ov.deleted_at IS NULL AND ov.status NOT IN ('suspended','inactive')");
    expect(organizerPublicSql()).toContain("o.deleted_at IS NULL");
  });
});

describe("evaluateArchiveImpact", () => {
  const base = {
    eventsWithRegistrations: [],
    upcomingPublishedEvents: 2,
    draftEvents: 1,
    pastEvents: 5,
    activeMembers: 3,
    totalConfirmedRegistrations: 120,
  };
  it("not blocked without upcoming confirmed registrations", () => {
    expect(evaluateArchiveImpact(base)).toMatchObject({ blocked: false, blockers: [] });
  });
  it("blocked when any upcoming event has confirmed athletes", () => {
    const r = evaluateArchiveImpact({
      ...base,
      eventsWithRegistrations: [{ id: 1, title: "10K", start_date: "2026-12-01", confirmed: 4 }],
    });
    expect(r).toMatchObject({ blocked: true, blockers: ["upcoming_registrations"] });
  });
  it("zero-count rows don't block", () => {
    expect(
      evaluateArchiveImpact({
        ...base,
        eventsWithRegistrations: [{ id: 1, title: "x", start_date: "2026-12-01", confirmed: 0 }],
      }).blocked,
    ).toBe(false);
  });
});

describe("archiveConfirmationMatches", () => {
  it.each([
    ["Club Ñandú Running", "club ñandu running", true],
    ["Club Ñandú Running", "  Club   Ñandú Running ", true],
    ["Jaguares", "jaguares", true],
    ["Jaguares", "Jaguar", false],
    ["Jaguares", "", false],
    ["Jaguares", null, false],
    ["Jaguares", 123, false],
    ["", "", false], // empty org name can never be confirmed by an empty string
  ])("%s vs %j → %s", (name, typed, ok) => {
    expect(archiveConfirmationMatches(name, typed)).toBe(ok);
  });
});
