import { describe, expect, it } from "vitest";
import { buildAttentionItems, daysUntilEvent, summarizeDistances } from "../../client/utils/eventOverview";

describe("daysUntilEvent", () => {
  const now = new Date(2026, 11, 16, 23, 30); // 16 dic 2026, late night local
  it("counts calendar days to the start date", () => {
    expect(daysUntilEvent("2027-03-14", now)).toBe(88);
    expect(daysUntilEvent("2027-03-14T06:00:00.000Z", now)).toBe(88);
    expect(daysUntilEvent("2026-12-16", now)).toBe(0);
    expect(daysUntilEvent("2026-12-10", now)).toBe(-6);
  });
  it("is null for missing / invalid dates", () => {
    expect(daysUntilEvent(null, now)).toBeNull();
    expect(daysUntilEvent("nope", now)).toBeNull();
  });
});

describe("summarizeDistances (Raíces del Sol shape)", () => {
  const cats = [
    { id: 1, name: "6K · Preventa", capacity: null, sold_count: 37 },
    { id: 2, name: "6K · Regular", capacity: null, sold_count: 0 },
    { id: 3, name: "12K · Preventa", capacity: null, sold_count: 28 },
    { id: 4, name: "21K · Preventa", capacity: null, sold_count: 92 },
    { id: 5, name: "21K · Regular", capacity: null, sold_count: 0 },
  ];
  it("merges tiers per distance, biggest first, share of total without capacity", () => {
    const rows = summarizeDistances(cats);
    expect(rows.map((r) => [r.label, r.sold, r.percent])).toEqual([
      ["21K", 92, 59],
      ["6K", 37, 24],
      ["12K", 28, 18],
    ]);
    expect(rows[0].stages).toEqual([{ label: "Preventa", sold: 92 }]);
    expect(rows[0].capacity).toBeNull();
  });
  it("uses capacity when every tier has one; caps the bar at 100", () => {
    const rows = summarizeDistances([
      { id: 1, name: "5K · Preventa", capacity: 50, sold_count: 40 },
      { id: 2, name: "5K · Regular", capacity: 50, sold_count: 10 },
      { id: 3, name: "10K", capacity: 10, sold_count: 12 },
    ]);
    expect(rows.find((r) => r.label === "5K")).toMatchObject({ sold: 50, capacity: 100, percent: 50 });
    expect(rows.find((r) => r.label === "10K")).toMatchObject({ capacity: 10, percent: 100 });
  });
  it("one unlimited tier makes the distance unlimited", () => {
    const [row] = summarizeDistances([
      { id: 1, name: "5K · Preventa", capacity: 50, sold_count: 5 },
      { id: 2, name: "5K · Regular", capacity: null, sold_count: 5 },
    ]);
    expect(row.capacity).toBeNull();
    expect(row.percent).toBe(100);
  });
  it("empty event", () => {
    expect(summarizeDistances([])).toEqual([]);
  });
});

describe("buildAttentionItems", () => {
  it("orders by urgency and skips zeros / hidden money", () => {
    expect(buildAttentionItems({ unpaidConfirmed: 2, pendingCount: 1, waitlistCount: 0, cancelledCount: 3 }).map((i) => i.kind)).toEqual([
      "unpaid",
      "pending",
      "cancelled",
    ]);
    expect(buildAttentionItems({ unpaidConfirmed: undefined, pendingCount: 0, waitlistCount: 0, cancelledCount: 0 })).toEqual([]);
  });
});
