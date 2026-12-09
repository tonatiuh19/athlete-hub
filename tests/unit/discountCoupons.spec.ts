import { describe, expect, it } from "vitest";
import {
  COUPON_ALPHABET,
  assertValidWindow,
  couponLocalToUtc,
  generateCouponCode,
  parseDiscountBatchBody,
  sanitizeCouponPrefix,
} from "../../server/discountCodes";
import { couponWindowStatus, formatCouponDate, utcToEventLocalInput } from "@/utils/couponWindow";

describe("coupon codes", () => {
  it("generates readable unique-looking codes with optional prefix", () => {
    const codes = new Set(Array.from({ length: 2000 }, () => generateCouponCode("ACME")));
    expect(codes.size).toBe(2000);
    for (const c of codes) {
      expect(c).toMatch(/^ACME-[A-Z0-9]{8}$/);
      for (const ch of c.slice(5)) expect(COUPON_ALPHABET).toContain(ch);
      expect(c.slice(5)).not.toMatch(/[01OIL]/);
    }
    expect(generateCouponCode(null)).toMatch(/^[A-Z0-9]{8}$/);
  });

  it("sanitizes prefixes", () => {
    expect(sanitizeCouponPrefix(" acme-2027! ")).toBe("ACME2027");
    expect(sanitizeCouponPrefix("")).toBeNull();
    expect(sanitizeCouponPrefix("X".repeat(30))?.length).toBe(16);
  });
});

describe("validity window (event timezone → UTC)", () => {
  it("converts Mexico City wall clock to UTC", () => {
    expect(couponLocalToUtc("2026-12-31T23:59", "America/Mexico_City")).toBe("2027-01-01 05:59:00");
    expect(couponLocalToUtc("2026-07-01T10:00", "America/Tijuana")).toBe("2026-07-01 17:00:00");
  });
  it("undefined keeps, empty clears, garbage throws", () => {
    expect(couponLocalToUtc(undefined, "America/Mexico_City")).toBeUndefined();
    expect(couponLocalToUtc("", "America/Mexico_City")).toBeNull();
    expect(() => couponLocalToUtc("31/12/2026", "America/Mexico_City")).toThrow();
  });
  it("rejects expiry before start", () => {
    expect(() => assertValidWindow("2027-01-02 00:00:00", "2027-01-01 00:00:00")).toThrow();
    expect(() => assertValidWindow(null, "2027-01-01 00:00:00")).not.toThrow();
  });
  it("round-trips for the picker and formats in the event timezone", () => {
    expect(utcToEventLocalInput("2027-01-01 05:59:00", "America/Mexico_City")).toBe("2026-12-31T23:59");
    expect(formatCouponDate("2027-01-01T05:59:00.000Z", "America/Mexico_City", "es-MX")).toMatch(/31/);
  });
  it("status", () => {
    const now = new Date("2026-12-10T00:00:00Z");
    expect(couponWindowStatus(null, null, now)).toBe("always");
    expect(couponWindowStatus(null, "2026-12-09 00:00:00", now)).toBe("expired");
    expect(couponWindowStatus("2026-12-20 00:00:00", null, now)).toBe("scheduled");
    expect(couponWindowStatus(null, "2026-12-11 00:00:00", now)).toBe("expiringSoon");
    expect(couponWindowStatus(null, "2027-02-01 00:00:00", now)).toBe("active");
  });
});

describe("batch body", () => {
  const tz = "America/Mexico_City";
  it("parses a valid batch", () => {
    const b = parseDiscountBatchBody(
      { name: "Sponsor", prefix: "acme", quantity: 100, uses_per_code: 1, discount_type: "fixed_cents", discount_value: 10000, valid_until_local: "2027-03-01T23:55" },
      tz,
    );
    expect(b).toMatchObject({ prefix: "ACME", quantity: 100, usesPerCode: 1, discountValue: 10000, validUntil: "2027-03-02 05:55:00" });
  });
  it("unlimited uses when empty; rejects bad input", () => {
    expect(parseDiscountBatchBody({ name: "X", quantity: 5, uses_per_code: "", discount_value: 10 }, tz).usesPerCode).toBeNull();
    expect(() => parseDiscountBatchBody({ name: "X", quantity: 0, discount_value: 10 }, tz)).toThrow(/Quantity/);
    expect(() => parseDiscountBatchBody({ name: "X", quantity: 5001, discount_value: 10 }, tz)).toThrow(/Quantity/);
    expect(() => parseDiscountBatchBody({ name: "X", quantity: 5, discount_value: 150 }, tz)).toThrow(/100/);
    expect(() => parseDiscountBatchBody({ name: "", quantity: 5, discount_value: 10 }, tz)).toThrow(/name/);
    expect(() =>
      parseDiscountBatchBody({ name: "X", quantity: 5, discount_value: 10, valid_from_local: "2027-02-01T00:00", valid_until_local: "2027-01-01T00:00" }, tz),
    ).toThrow(/after/);
  });
});

import { wallClockToUtc } from "@shared/checkInWindow";

describe("wallClockToUtc regression (shared with check-in windows)", () => {
  it("handles midnight on the 1st after a 31-day month", () => {
    expect(wallClockToUtc("2027-02-01 00:00:00", "America/Mexico_City")?.toISOString()).toBe("2027-02-01T06:00:00.000Z");
    expect(wallClockToUtc("2026-11-01 00:00:00", "America/Mexico_City")?.toISOString()).toBe("2026-11-01T06:00:00.000Z");
  });
  it("still rejects non-existent DST times", () => {
    expect(wallClockToUtc("2027-03-14 02:30:00", "America/New_York")).toBeNull();
  });
});

import { simulationStartDateUtc } from "../../server/simulation";
describe("simulationStartDateUtc", () => {
  it("anchors a bare date to 08:00 Mexico City (UTC 14:00)", () => {
    expect(simulationStartDateUtc("2027-06-01")).toBe("2027-06-01 14:00:00");
  });
  it("passes full datetimes through", () => {
    expect(simulationStartDateUtc("2027-06-01 08:00:00")).toBe("2027-06-01 08:00:00");
  });
});
