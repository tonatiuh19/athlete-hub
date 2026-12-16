import { describe, expect, it } from "vitest";
import {
  categoriesForFromPrice,
  categoryWindowOrderError,
  getCategoryWindowStatus,
  parseCategoryWindowBound,
} from "@shared/eventLifecycle";

// Raíces del Sol style price stages (UTC instants).
const NOW = Date.parse("2026-12-22T12:00:00Z");
const preventa = { id: 1, registration_opens_at: "2026-12-16T06:00:00Z", registration_closes_at: "2026-12-21T05:59:59Z" };
const regular = { id: 2, registration_opens_at: "2026-12-21T06:00:00Z", registration_closes_at: "2027-03-01T05:59:59Z" };
const late = { id: 3, registration_opens_at: "2027-03-01T06:00:00Z", registration_closes_at: "2027-03-06T05:59:59Z" };
const plain = { id: 4, registration_opens_at: null, registration_closes_at: null };

describe("getCategoryWindowStatus", () => {
  it("classifies each stage like checkout does", () => {
    expect(getCategoryWindowStatus(preventa, NOW)).toBe("closed");
    expect(getCategoryWindowStatus(regular, NOW)).toBe("open");
    expect(getCategoryWindowStatus(late, NOW)).toBe("not_open");
  });

  it("treats a category without dates as open (follows the event window)", () => {
    expect(getCategoryWindowStatus(plain, NOW)).toBe("open");
  });

  it("is inclusive of the exact open instant", () => {
    expect(getCategoryWindowStatus(regular, Date.parse(regular.registration_opens_at))).toBe("open");
  });
});

describe("categoriesForFromPrice", () => {
  it("drops closed stages but keeps upcoming ones", () => {
    expect(categoriesForFromPrice([preventa, regular, late], NOW).map((c) => c.id)).toEqual([2, 3]);
  });

  it("falls back to every category when all have closed", () => {
    const after = Date.parse("2027-04-01T00:00:00Z");
    expect(categoriesForFromPrice([preventa, regular, late], after).map((c) => c.id)).toEqual([1, 2, 3]);
  });
});

describe("formatEventDate with the event timezone", () => {
  // Regular stage of Raíces del Sol: opens 21 dic 2026 00:00 Tulum (UTC−5) = 05:00 UTC.
  const opens = "2026-12-21T05:00:00.000Z";

  it("shows the event-local day (21) instead of the viewer's day", async () => {
    const { formatEventDate } = await import("@/utils/eventFormat");
    expect(formatEventDate(opens, "es", "America/Cancun")).toMatch(/\b21\b/);
    expect(formatEventDate(opens, "es", "America/Mexico_City")).toMatch(/\b20\b/);
  });

  it("keeps the old behaviour when no timezone is given", async () => {
    const { formatEventDate } = await import("@/utils/eventFormat");
    expect(formatEventDate(opens, "es")).toBe(formatEventDate(opens, "es", undefined));
  });
});

describe("parseCategoryWindowBound", () => {
  it("keeps undefined as untouched and empty as clear", () => {
    expect(parseCategoryWindowBound(undefined)).toEqual({ value: undefined });
    expect(parseCategoryWindowBound("")).toEqual({ value: null });
    expect(parseCategoryWindowBound(null)).toEqual({ value: null });
  });
  it("normalizes ISO instants and offsets to UTC DATETIME", () => {
    expect(parseCategoryWindowBound("2026-12-21T05:00:00.000Z").value).toBe("2026-12-21 05:00:00");
    expect(parseCategoryWindowBound("2026-12-21T00:00:00-05:00").value).toBe("2026-12-21 05:00:00");
    expect(parseCategoryWindowBound("2026-12-21 05:00:00").value).toBe("2026-12-21 05:00:00");
  });
  it("rejects garbage", () => {
    expect(parseCategoryWindowBound("nope").error).toBeTruthy();
  });
  it("orders opens before closes", () => {
    expect(categoryWindowOrderError("2026-12-21 05:00:00", "2026-12-20 05:00:00")).toBeTruthy();
    expect(categoryWindowOrderError("2026-12-20 05:00:00", "2026-12-21 05:00:00")).toBeNull();
    expect(categoryWindowOrderError(null, "2026-12-21 05:00:00")).toBeNull();
  });
});
