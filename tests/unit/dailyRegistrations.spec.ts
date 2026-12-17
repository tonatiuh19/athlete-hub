import { describe, expect, it } from "vitest";
import { bucketDailyRegistrations, fillDailySeries } from "@shared/dailyRegistrations";

describe("bucketDailyRegistrations", () => {
  it("groups UTC hours into Mexico City days (late-night sales stay on the local day)", () => {
    const out = bucketDailyRegistrations(
      [
        { hour_utc: "2026-12-10 03:00:00", count: 2 }, // Dec 9, 21:00 CDMX
        { hour_utc: "2026-12-10 18:00:00", count: 3 },
        { hour_utc: "bad", count: 9 },
      ],
      "America/Mexico_City",
    );
    expect(out).toEqual([
      { date: "2026-12-09", count: 2 },
      { date: "2026-12-10", count: 3 },
    ]);
  });

  it("falls back to UTC on an unknown zone", () => {
    expect(bucketDailyRegistrations([{ hour_utc: "2026-12-10 03:00:00", count: 1 }], "Nope/Zone")).toEqual([
      { date: "2026-12-10", count: 1 },
    ]);
  });

  it("zero-fills the last N days", () => {
    const s = fillDailySeries([{ date: "2026-12-15", count: 4 }], "2026-12-16", 3);
    expect(s).toEqual([
      { date: "2026-12-14", count: 0 },
      { date: "2026-12-15", count: 4 },
      { date: "2026-12-16", count: 0 },
    ]);
  });
});


import { registrationPace } from "@/utils/eventOverview";

describe("registrationPace", () => {
  it("splits today, last 7 days and the week before", () => {
    const p = registrationPace(
      [
        { date: "2026-12-16", count: 2 },
        { date: "2026-12-10", count: 5 },
        { date: "2026-12-09", count: 4 },
        { date: "2026-12-02", count: 3 },
        { date: "2026-12-01", count: 9 },
      ],
      "2026-12-16",
    );
    expect(p).toEqual({ today: 2, last7: 7, prev7: 4, dailyAvg7: 1 });
  });
});
