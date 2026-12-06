import { describe, expect, it } from "vitest";
import {
  activeDateShortcut,
  activePriceBucket,
  countActiveFilters,
  dateShortcutRange,
} from "@/utils/eventSearchShortcuts";
import {
  buildMarketplaceQueryParams,
  filtersFromSearchParams,
  marketplaceFiltersToSearchParams,
  normalizeMarketplaceFilters,
} from "@/utils/eventsBrowseFilters";
import type { MarketplaceFilters } from "@/store/slices/marketplaceSlice";

const base: MarketplaceFilters = {
  q: "",
  sport: "",
  organizer: "",
  city: "",
  geoCityId: "",
  featured: false,
  dateFrom: "",
  dateTo: "",
  minPrice: "",
  maxPrice: "",
  sort: "date_asc",
};

describe("dateShortcutRange", () => {
  it("weekend from a Wednesday is the coming Sat–Sun", () => {
    expect(dateShortcutRange("weekend", new Date(2026, 9, 21))).toEqual({
      dateFrom: "2026-10-24",
      dateTo: "2026-10-25",
    });
  });

  it("weekend on a Saturday starts today", () => {
    expect(dateShortcutRange("weekend", new Date(2026, 9, 24, 22))).toEqual({
      dateFrom: "2026-10-24",
      dateTo: "2026-10-25",
    });
  });

  it("weekend on a Sunday is just today", () => {
    expect(dateShortcutRange("weekend", new Date(2026, 9, 25))).toEqual({
      dateFrom: "2026-10-25",
      dateTo: "2026-10-25",
    });
  });

  it("month runs from today to month end", () => {
    expect(dateShortcutRange("month", new Date(2026, 1, 10))).toEqual({
      dateFrom: "2026-02-10",
      dateTo: "2026-02-28",
    });
  });

  it("recognizes the active shortcut", () => {
    const now = new Date(2026, 9, 19);
    const r = dateShortcutRange("next3months", now);
    expect(activeDateShortcut(r.dateFrom, r.dateTo, now)).toBe("next3months");
    expect(activeDateShortcut("2026-01-01", "2026-01-02", now)).toBeNull();
  });
});

describe("price + organizer filters", () => {
  it("maps price buckets", () => {
    expect(activePriceBucket("", "0")).toBe("free");
    expect(activePriceBucket("500", "1000")).toBe("500to1000");
    expect(activePriceBucket("", "")).toBeNull();
  });

  it("round-trips organizer and prices through the URL", () => {
    const f = normalizeMarketplaceFilters({ ...base, organizer: "triboo-events", minPrice: "500", maxPrice: "1000" });
    const params = marketplaceFiltersToSearchParams(f);
    expect(params.get("organizer")).toBe("triboo-events");
    expect(params.get("minPrice")).toBe("500");
    const parsed = filtersFromSearchParams(params);
    expect(parsed.organizer).toBe("triboo-events");
    expect(parsed.maxPrice).toBe("1000");
  });

  it("sends prices to the API in cents", () => {
    const q = buildMarketplaceQueryParams({ ...base, minPrice: "500", maxPrice: "0", organizer: "x" });
    expect(q.minPrice).toBe(50000);
    expect(q.maxPrice).toBe(0);
    expect(q.organizer).toBe("x");
  });

  it("drops invalid price values", () => {
    expect(normalizeMarketplaceFilters({ ...base, minPrice: "-5", maxPrice: "abc" })).toMatchObject({
      minPrice: "",
      maxPrice: "",
    });
  });

  it("counts active filters (search text excluded)", () => {
    expect(countActiveFilters({ ...base, q: "x" })).toBe(0);
    expect(
      countActiveFilters({ ...base, sport: "running", geoCityId: "1", dateFrom: "2026-01-01", maxPrice: "0" }),
    ).toBe(4);
  });
});
