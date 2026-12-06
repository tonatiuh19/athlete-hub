import { describe, expect, it } from "vitest";
import {
  MAX_PROCESSOR_PERCENT,
  OXXO_MAX_CENTS,
  V2_2026_PLAN,
  computeV2FeeParts,
  methodAllowedForAmount,
  parseProcessorRates,
  type FeeContext,
} from "@shared/feePlans";
import {
  applyDiscountToCheckout,
  computeCheckoutBreakdown,
  computeDiscountedCheckoutWithExtras,
  validatePaidCategoryPricing,
} from "@shared/checkoutBreakdown";
import { computeGroupOrderPreview } from "@shared/groupOrderPricing";
import { marginalFeeContext } from "@/utils/clientFeeContext";

const ctx = (over: Partial<FeeContext> = {}): FeeContext => ({
  plan: V2_2026_PLAN,
  processor: "stripe",
  method: "card",
  participants: 1,
  ...over,
});

describe("v2 money boundaries", () => {
  it("absorb_all rejects prices that would leave the organizer negative", () => {
    // MX$15 sticker: Triboo ~12.21 + Stripe ~4.11 > 15
    expect(
      validatePaidCategoryPricing({
        name: "Cheap",
        priceCents: 1500,
        serviceFeePercent: 11,
        feePresentation: "absorb_all",
        feeContext: ctx(),
      }),
    ).toMatch(/at least/i);
    // Legacy 11% accepted the same price — the v2 guard is stricter, as intended.
    expect(
      validatePaidCategoryPricing({
        name: "Cheap",
        priceCents: 1500,
        serviceFeePercent: 11,
        feePresentation: "absorb_all",
      }),
    ).toBeNull();
  });

  it("pass_through never loses money for the organizer at any price", () => {
    for (const L of [1, 99, 1000, 1500, 49_999, 10_000_000]) {
      const p = computeV2FeeParts({ listPriceCents: L, feePresentation: "pass_through", ctx: ctx({ method: "oxxo" }) });
      expect(p.organizerReceivesCents).toBe(L);
      expect(p.athleteTotalCents).toBeGreaterThan(L);
    }
  });

  it("all fee parts are non-negative integers", () => {
    for (const L of [1, 333, 12_345, 777_777]) {
      for (const fp of ["pass_through", "absorb_all"] as const) {
        const p = computeV2FeeParts({ listPriceCents: L, feePresentation: fp, ctx: ctx() });
        for (const v of [p.tribooFeeCents, p.tribooFeeIvaCents, p.processorFeeCents, p.processorFeeIvaCents]) {
          expect(Number.isInteger(v)).toBe(true);
          expect(v).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });

  it("SPEI flat fee has no percentage component", () => {
    const small = computeV2FeeParts({ listPriceCents: 10_000, feePresentation: "absorb_all", ctx: ctx({ method: "spei" }) });
    const big = computeV2FeeParts({ listPriceCents: 1_000_000, feePresentation: "absorb_all", ctx: ctx({ method: "spei" }) });
    expect(small.processorFeeCents + small.processorFeeIvaCents).toBe(812);
    expect(big.processorFeeCents + big.processorFeeIvaCents).toBe(812);
  });
});

describe("discount edge cases (v2)", () => {
  it("100% total discount on pass_through only removes registration + Triboo, never processor", () => {
    const { breakdown } = applyDiscountToCheckout({
      listPriceCents: 50_000,
      serviceFeePercent: 11,
      feePresentation: "pass_through",
      feeContext: ctx(),
      discount: { discount_type: "percent", discount_value: 100, applies_to: "total", min_purchase_cents: null },
    });
    expect(breakdown.listPriceCents).toBe(0);
    expect(breakdown.athleteTotalCents).toBe(0);
  });

  it("fixed service_fee discount larger than Triboo fee is capped", () => {
    const { breakdown, discountAmountCents } = applyDiscountToCheckout({
      listPriceCents: 20_000,
      serviceFeePercent: 11,
      feePresentation: "pass_through",
      feeContext: ctx(),
      discount: { discount_type: "fixed_cents", discount_value: 999_999, applies_to: "service_fee", min_purchase_cents: null },
    });
    expect(breakdown.tribooFeeCents).toBe(0);
    expect(discountAmountCents).toBe(1700 + 272);
    expect(breakdown.stripeOrganizerTransferCents).toBe(20_000);
  });

  it("min purchase is enforced on v2", () => {
    expect(() =>
      applyDiscountToCheckout({
        listPriceCents: 10_000,
        serviceFeePercent: 11,
        feePresentation: "pass_through",
        feeContext: ctx(),
        discount: { discount_type: "percent", discount_value: 10, applies_to: "registration", min_purchase_cents: 50_000 },
      }),
    ).toThrow(/Minimum purchase/);
  });

  it("registration discount + extras keeps organizer share = discounted list + extras", () => {
    const b = computeDiscountedCheckoutWithExtras({
      categoryListPriceCents: 50_000,
      discountedListPriceCents: 40_000,
      discountAmountCents: 10_000,
      extrasSubtotalCents: 15_000,
      serviceFeePercent: 11,
      feePresentation: "pass_through",
      feeContext: ctx(),
    });
    expect(b.stripeOrganizerTransferCents).toBe(55_000);
  });
});

describe("groups & extras", () => {
  it("free lines in a group don't pay the MX$10", () => {
    const g = computeGroupOrderPreview({
      lines: [
        { lineId: "paid", categoryPriceCents: 50_000, extras: [] },
        { lineId: "free", categoryPriceCents: 0, extras: [] },
      ],
      serviceFeePercent: 11,
      feePresentation: "pass_through",
      feeContext: ctx(),
    });
    const single = computeCheckoutBreakdown({ listPriceCents: 50_000, serviceFeePercent: 11, feeContext: ctx() });
    expect(g.totalCents).toBe(single.athleteTotalCents);
  });

  it("marginal extras context drops fixed fees only", () => {
    const m = marginalFeeContext(ctx())!;
    expect(m.plan.tribooFixedCents).toBe(0);
    expect(m.plan.processorRates.stripe.card.fixedCents).toBe(0);
    expect(m.plan.processorRates.stripe.card.percent).toBe(3.6);
    expect(marginalFeeContext(null)).toBeNull();
  });
});

describe("limits & validation", () => {
  it("OXXO amount limits", () => {
    expect(methodAllowedForAmount("oxxo", OXXO_MAX_CENTS)).toBe(true);
    expect(methodAllowedForAmount("oxxo", OXXO_MAX_CENTS + 1)).toBe(false);
    expect(methodAllowedForAmount("oxxo", 999)).toBe(false);
    expect(methodAllowedForAmount("card", 50_000_000)).toBe(true);
  });

  it("processor percent is clamped so the gross-up stays finite", () => {
    const rates = parseProcessorRates({ stripe: { card: { percent: 95, fixedCents: 300 } } });
    expect(rates.stripe.card.percent).toBe(MAX_PROCESSOR_PERCENT);
    const plan = { ...V2_2026_PLAN, processorRates: rates };
    const p = computeV2FeeParts({ listPriceCents: 50_000, feePresentation: "pass_through", ctx: ctx({ plan }) });
    expect(Number.isFinite(p.athleteTotalCents)).toBe(true);
    expect(p.organizerReceivesCents).toBe(50_000);
  });

  it("malformed JSON rates fall back to seeded defaults", () => {
    expect(parseProcessorRates("not json").stripe.card.percent).toBe(3.6);
    expect(parseProcessorRates(null).mercadopago.oxxo.fixedCents).toBe(400);
  });
});

describe("legacy regression (fee_plan_id NULL)", () => {
  it("matches historical 11% values exactly", () => {
    const pass = computeCheckoutBreakdown({ listPriceCents: 123_456, serviceFeePercent: 11 });
    expect(pass.serviceFeeCents).toBe(13_580);
    expect(pass.athleteTotalCents).toBe(137_036);
    const absorb = computeCheckoutBreakdown({ listPriceCents: 123_456, serviceFeePercent: 11, feePresentation: "absorb_all" });
    expect(absorb.athleteTotalCents).toBe(123_456);
    expect(absorb.stripeOrganizerTransferCents).toBe(123_456 - 13_580);
    expect(pass.feeModel).toBeUndefined();
  });
});

import { V2_MIN_PAID_PRICE_CENTS, v2PaidPriceTooLow } from "@shared/feePlans";
import { categoryQuantitiesFromMeta } from "../../server/capacityHolds";

describe("v2 minimum price & capacity holds", () => {
  it("MX$50 minimum for paid tickets, free stays allowed", () => {
    expect(v2PaidPriceTooLow(0)).toBe(false);
    expect(v2PaidPriceTooLow(4_999)).toBe(true);
    expect(v2PaidPriceTooLow(V2_MIN_PAID_PRICE_CENTS)).toBe(false);
    expect(
      validatePaidCategoryPricing({ name: "X", priceCents: 4_000, serviceFeePercent: 11, feePresentation: "pass_through", feeContext: ctx() }),
    ).toMatch(/at least/);
    // Legacy events are not affected by the minimum.
    expect(
      validatePaidCategoryPricing({ name: "X", priceCents: 4_000, serviceFeePercent: 11, feePresentation: "pass_through" }),
    ).toBeNull();
  });
  it("holds count every participant per category in a group", () => {
    const q = categoryQuantitiesFromMeta({
      categoryId: 1,
      orderMode: "group",
      lineItems: [{ categoryId: 1 }, { categoryId: 2 }, { categoryId: 1 }],
    });
    expect([...q.entries()]).toEqual([[1, 2], [2, 1]]);
    expect([...categoryQuantitiesFromMeta({ categoryId: 7 }).entries()]).toEqual([[7, 1]]);
  });
});
