import { describe, it, expect } from "vitest";
import { formatMoneyCents, formatPriceMxn } from "../../client/utils/eventFormat.js";

describe("formatPriceMxn", () => {
  it("keeps whole pesos without decimals", () => {
    expect(formatPriceMxn(25000, "es")).toBe("$250 MXN");
    expect(formatPriceMxn(0, "es")).toBe("$0 MXN");
  });

  it("never rounds cents away (summary must match the amount charged)", () => {
    expect(formatPriceMxn(27250, "es")).toBe("$272.50 MXN");
    expect(formatPriceMxn(2250, "en")).toBe("$22.50 MXN");
    expect(formatPriceMxn(38150, "es")).toBe("$381.50 MXN");
  });

  it("formats thousands with separators", () => {
    expect(formatPriceMxn(453700, "es")).toBe("$4,537 MXN");
    expect(formatPriceMxn(453750, "en")).toBe("$4,537.50 MXN");
  });
});

describe("formatMoneyCents", () => {
  it("accepts number locales used by staff tables and keeps two decimals for cents", () => {
    expect(formatMoneyCents(16650, "es-MX")).toBe("166.50");
    expect(formatMoneyCents(27750, "en-US")).toBe("277.50");
    expect(formatMoneyCents(0, "es-MX")).toBe("0");
    expect(formatMoneyCents(120000, "es")).toBe("1,200");
  });
});
