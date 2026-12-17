import { describe, expect, it } from "vitest";
import { buildPayoutCalendar, projectPayoutDate, type PayoutScheduleInfo } from "../../shared/payoutCalendar";

const daily: PayoutScheduleInfo = { interval: "daily", delay_days: 7, weekly_anchor: null, monthly_anchor: null };
const sec = (iso: string) => Math.floor(new Date(iso).getTime() / 1000);

describe("projectPayoutDate", () => {
  it("daily: the day the money becomes available, never in the past", () => {
    expect(projectPayoutDate("2026-12-21", daily, "2026-12-17")).toBe("2026-12-21");
    expect(projectPayoutDate("2026-12-10", daily, "2026-12-17")).toBe("2026-12-17");
  });
  it("weekly: next anchor weekday on or after", () => {
    const w = { ...daily, interval: "weekly" as const, weekly_anchor: "friday" };
    expect(projectPayoutDate("2026-12-21", w, "2026-12-17")).toBe("2026-12-25"); // Mon → Fri
    expect(projectPayoutDate("2026-12-25", w, "2026-12-17")).toBe("2026-12-25");
  });
  it("monthly: anchor day, clamped to short months", () => {
    const m = { ...daily, interval: "monthly" as const, monthly_anchor: 31 };
    expect(projectPayoutDate("2027-02-03", m, "2026-12-17")).toBe("2027-02-28");
    expect(projectPayoutDate("2026-12-21", { ...m, monthly_anchor: 15 }, "2026-12-17")).toBe("2027-01-15");
  });
  it("manual: no date", () => {
    expect(projectPayoutDate("2026-12-21", { ...daily, interval: "manual" }, "2026-12-17")).toBeNull();
  });
});

describe("buildPayoutCalendar", () => {
  const now = new Date("2026-12-17T18:00:00Z");

  it("groups pending funds by payout day and event, and keeps real payouts with their status", () => {
    const cal = buildPayoutCalendar({
      schedule: daily,
      currency: "mxn",
      now,
      pending: [
        { available_on: sec("2026-12-21T12:00:00Z"), net_cents: 30_000, event_id: 1, title: "Raíces del Sol" },
        { available_on: sec("2026-12-21T15:00:00Z"), net_cents: 13_000, event_id: 1, title: "Raíces del Sol" },
        { available_on: sec("2026-12-21T16:00:00Z"), net_cents: -5_000, event_id: null, title: null },
        { available_on: sec("2026-12-23T12:00:00Z"), net_cents: 20_000, event_id: 2, title: "Trail" },
      ],
      payouts: [
        { arrival_date: sec("2026-12-10T12:00:00Z"), amount_cents: 50_000, status: "paid", events: [{ event_id: 1, title: "Raíces del Sol", amount_cents: 50_000 }] },
        { arrival_date: sec("2026-12-18T12:00:00Z"), amount_cents: 43_000, status: "in_transit", events: [] },
      ],
    });
    expect(cal.days.map((d) => [d.date, d.status, d.amount_cents])).toEqual([
      ["2026-12-10", "paid", 50_000],
      ["2026-12-18", "in_transit", 43_000],
      ["2026-12-21", "estimated", 38_000],
      ["2026-12-23", "estimated", 20_000],
    ]);
    expect(cal.days[2].events).toEqual([
      { event_id: 1, title: "Raíces del Sol", amount_cents: 43_000 },
      { event_id: null, title: null, amount_cents: -5_000 },
    ]);
    expect(cal.totals).toEqual({ upcoming_cents: 58_000, in_transit_cents: 43_000, paid_cents: 50_000 });
  });

  it("days use the Mexico City calendar, not UTC", () => {
    // 2026-12-21 03:00 UTC is still Dec 20 in Mexico City.
    const cal = buildPayoutCalendar({
      schedule: daily,
      currency: "mxn",
      now,
      pending: [{ available_on: sec("2026-12-21T03:00:00Z"), net_cents: 100, event_id: 1, title: "A" }],
      payouts: [],
    });
    expect(cal.days[0].date).toBe("2026-12-20");
  });

  it("manual schedule puts pending money in one unscheduled bucket", () => {
    const cal = buildPayoutCalendar({
      schedule: { ...daily, interval: "manual" },
      currency: "mxn",
      now,
      pending: [{ available_on: sec("2026-12-21T12:00:00Z"), net_cents: 100, event_id: 1, title: "A" }],
      payouts: [],
    });
    expect(cal.days).toEqual([{ date: "", status: "unscheduled", amount_cents: 100, events: [{ event_id: 1, title: "A", amount_cents: 100 }] }]);
  });
});
