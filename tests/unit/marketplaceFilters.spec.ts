import { describe, expect, it } from "vitest";
import { appendMarketplaceListFilters, type MarketplaceListFilters } from "../../server/eventsMarketplaceSearch";

const base: MarketplaceListFilters = {
  sport: null,
  city: null,
  resolvedGeoCity: null,
  featured: null,
  dateFrom: null,
  dateTo: null,
  minPrice: null,
  maxPrice: null,
};

describe("appendMarketplaceListFilters", () => {
  it("adds nothing without filters", () => {
    const params: unknown[] = [];
    expect(appendMarketplaceListFilters("X", params, base)).toBe("X");
    expect(params).toEqual([]);
  });

  it("filters by organizer slug with a bound parameter (no SQL injection)", () => {
    const params: unknown[] = [];
    const sql = appendMarketplaceListFilters("X", params, { ...base, organizer: "a' OR 1=1 --" });
    expect(sql).toContain("o.slug = ?");
    expect(params).toEqual(["a' OR 1=1 --"]);
  });

  it("free (maxPrice 0) still applies — zero is not 'unset'", () => {
    const params: unknown[] = [];
    const sql = appendMarketplaceListFilters("X", params, { ...base, maxPrice: 0 });
    expect(sql).toContain("from_price_cents <= ?");
    expect(params).toEqual([0]);
  });

  it("ignores NaN prices", () => {
    const params: unknown[] = [];
    appendMarketplaceListFilters("X", params, { ...base, minPrice: Number.NaN });
    expect(params).toEqual([]);
  });
});
