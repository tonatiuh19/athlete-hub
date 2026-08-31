import { describe, it, expect } from "vitest";
import {
  resolveCheckoutRail,
  resolveServiceFeePercentForRail,
} from "../../shared/payoutRail";

describe("payout rail", () => {
  it("prefers ready preferred rail", () => {
    expect(
      resolveCheckoutRail({
        preferred: "mercadopago",
        stripeReady: true,
        mpReady: true,
      }),
    ).toEqual({ ok: true, rail: "mercadopago", fallback: false });
  });

  it("falls back to the other rail", () => {
    expect(
      resolveCheckoutRail({
        preferred: "mercadopago",
        stripeReady: true,
        mpReady: false,
      }),
    ).toEqual({ ok: true, rail: "stripe", fallback: true });
  });

  it("falls back from stripe to mercadopago when preferred stripe is not ready", () => {
    expect(
      resolveCheckoutRail({
        preferred: "stripe",
        stripeReady: false,
        mpReady: true,
      }),
    ).toEqual({ ok: true, rail: "mercadopago", fallback: true });
  });

  it("blocks when neither ready", () => {
    const r = resolveCheckoutRail({
      preferred: "stripe",
      stripeReady: false,
      mpReady: false,
    });
    expect(r.ok).toBe(false);
  });

  it("prefers manual when preferred and manualReady", () => {
    expect(
      resolveCheckoutRail({
        preferred: "manual",
        stripeReady: false,
        mpReady: false,
        manualReady: true,
      }),
    ).toEqual({ ok: true, rail: "manual", fallback: false });
  });

  it("falls back to manual when stripe/mp not ready", () => {
    expect(
      resolveCheckoutRail({
        preferred: "stripe",
        stripeReady: false,
        mpReady: false,
        manualReady: true,
      }),
    ).toEqual({ ok: true, rail: "manual", fallback: true });
  });

  it("blocks when all three rails not ready", () => {
    const r = resolveCheckoutRail({
      preferred: "manual",
      stripeReady: false,
      mpReady: false,
      manualReady: false,
    });
    expect(r.ok).toBe(false);
  });

  it("uses 13% for MP when no event override", () => {
    expect(
      resolveServiceFeePercentForRail({
        organizerFee: 11,
        rail: "mercadopago",
      }),
    ).toBe(13);
  });

  it("keeps event override over rail default", () => {
    expect(
      resolveServiceFeePercentForRail({
        eventFee: 9,
        organizerFee: 11,
        rail: "mercadopago",
      }),
    ).toBe(9);
  });
});
