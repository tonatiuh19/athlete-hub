import { describe, expect, it } from "vitest";
import {
  V2_2026_PLAN,
  computeV2FeeParts,
  mpExcludedPaymentTypes,
  mpMarketplaceFeeCents,
  normalizeEnabledPaymentMethods,
  stripePaymentMethodTypes,
  type FeeContext,
} from "@shared/feePlans";
import {
  applyDiscountToCheckout,
  computeCheckoutBreakdown,
  computeDiscountedCheckoutWithExtras,
} from "@shared/checkoutBreakdown";
import { computeCheckoutBreakdownForMsiPlan } from "@shared/msi";
import { computeGroupOrderPreview } from "@shared/groupOrderPricing";

const card: FeeContext = {
  plan: V2_2026_PLAN,
  processor: "stripe",
  method: "card",
  participants: 1,
};

describe("v2 fee plan", () => {
  it("Triboo fee is 3.5% + MX$10 with independent 16% IVA", () => {
    const p = computeV2FeeParts({ listPriceCents: 50000, feePresentation: "pass_through", ctx: card });
    expect(p.tribooFeeCents).toBe(1750 + 1000);
    expect(p.tribooFeeIvaCents).toBe(440);
  });

  it("pass_through grosses up so organizer receives exactly the list price", () => {
    for (const L of [10000, 50000, 123456, 999900]) {
      for (const method of ["card", "oxxo", "spei"] as const) {
        for (const processor of ["stripe", "mercadopago"] as const) {
          const ctx = { ...card, method, processor };
          const p = computeV2FeeParts({ listPriceCents: L, feePresentation: "pass_through", ctx });
          expect(p.organizerReceivesCents).toBe(L);
          const rate = V2_2026_PLAN.processorRates[processor][method];
          const actualProcessorGross = Math.round(
            (p.athleteTotalCents * (rate.percent / 100) + rate.fixedCents) * 1.16,
          );
          // Processor's real fee on T is covered by the cut (within 1 cent rounding).
          expect(p.platformCutCents - p.tribooFeeCents - p.tribooFeeIvaCents).toBeGreaterThanOrEqual(
            actualProcessorGross - 1,
          );
          expect(
            L + p.tribooFeeCents + p.tribooFeeIvaCents + p.processorFeeCents + p.processorFeeIvaCents,
          ).toBe(p.athleteTotalCents);
        }
      }
    }
  });

  it("absorb_all keeps sticker price and deducts both fees", () => {
    const p = computeV2FeeParts({ listPriceCents: 50000, feePresentation: "absorb_all", ctx: card });
    expect(p.athleteTotalCents).toBe(50000);
    // Stripe card on 500: (18 + 3) * 1.16 = 24.36
    expect(p.processorFeeCents + p.processorFeeIvaCents).toBe(2436);
    expect(p.organizerReceivesCents).toBe(50000 - 3190 - 2436);
  });

  it("MX$10 is charged per participant", () => {
    const p = computeV2FeeParts({
      listPriceCents: 100000,
      feePresentation: "pass_through",
      ctx: { ...card, participants: 3 },
    });
    expect(p.tribooFeeCents).toBe(3500 + 3000);
  });

  it("free registrations cost nothing", () => {
    const b = computeCheckoutBreakdown({ listPriceCents: 0, serviceFeePercent: 11, feeContext: card });
    expect(b.athleteTotalCents).toBe(0);
    expect(b.serviceFeeCents).toBe(0);
  });

  it("Mercado Pago marketplace fee is only Triboo fee + IVA", () => {
    const p = computeV2FeeParts({
      listPriceCents: 50000,
      feePresentation: "pass_through",
      ctx: { ...card, processor: "mercadopago" },
    });
    expect(mpMarketplaceFeeCents(p)).toBe(2750 + 440);
  });
});

describe("checkoutBreakdown integration", () => {
  it("legacy path unchanged without fee context", () => {
    const b = computeCheckoutBreakdown({ listPriceCents: 50000, serviceFeePercent: 11 });
    expect(b.serviceFeeCents).toBe(5500);
    expect(b.athleteTotalCents).toBe(55500);
    expect(b.feeModel).toBeUndefined();
  });

  it("v2 breakdown: service fee = Stripe application fee = T - organizer share", () => {
    const b = computeCheckoutBreakdown({ listPriceCents: 50000, serviceFeePercent: 11, feeContext: card });
    expect(b.feeModel).toBe("v2");
    expect(b.stripeOrganizerTransferCents).toBe(50000);
    expect(b.athleteTotalCents - b.serviceFeeCents).toBe(50000);
  });

  it("service_fee discount only reduces Triboo part", () => {
    const { breakdown, discountAmountCents } = applyDiscountToCheckout({
      listPriceCents: 50000,
      serviceFeePercent: 11,
      feePresentation: "pass_through",
      feeContext: card,
      discount: { discount_type: "percent", discount_value: 100, applies_to: "service_fee", min_purchase_cents: null },
    });
    expect(discountAmountCents).toBe(3190);
    expect(breakdown.tribooFeeCents).toBe(0);
    expect(breakdown.processorFeeCents).toBeGreaterThan(0);
    expect(breakdown.stripeOrganizerTransferCents).toBe(50000);
  });

  it("registration discount reprices on discounted list", () => {
    const { breakdown } = applyDiscountToCheckout({
      listPriceCents: 50000,
      serviceFeePercent: 11,
      feePresentation: "pass_through",
      feeContext: card,
      discount: { discount_type: "fixed_cents", discount_value: 10000, applies_to: "registration", min_purchase_cents: null },
    });
    expect(breakdown.listPriceCents).toBe(40000);
    expect(breakdown.stripeOrganizerTransferCents).toBe(40000);
  });

  it("extras keep fee-side discount", () => {
    const b = computeDiscountedCheckoutWithExtras({
      categoryListPriceCents: 50000,
      discountedListPriceCents: 50000,
      discountAmountCents: 1000,
      extrasSubtotalCents: 20000,
      serviceFeePercent: 11,
      feePresentation: "pass_through",
      feeContext: card,
    });
    const full = computeCheckoutBreakdown({ listPriceCents: 70000, serviceFeePercent: 11, feeContext: card });
    expect((b.tribooFeeCents ?? 0) + (b.tribooFeeIvaCents ?? 0)).toBe(
      (full.tribooFeeCents ?? 0) + (full.tribooFeeIvaCents ?? 0) - 1000,
    );
  });

  it("MSI grosses up Stripe surcharge on card", () => {
    const base = computeCheckoutBreakdownForMsiPlan({
      listPriceCents: 200000,
      baseServiceFeePercent: 11,
      feePresentation: "pass_through",
      planMonths: null,
      feeContext: card,
    });
    const msi = computeCheckoutBreakdownForMsiPlan({
      listPriceCents: 200000,
      baseServiceFeePercent: 11,
      feePresentation: "pass_through",
      planMonths: 3,
      feeContext: card,
    });
    expect(msi.athleteTotalCents).toBeGreaterThan(base.athleteTotalCents);
    expect(msi.stripeOrganizerTransferCents).toBe(200000);
  });

  it("group preview charges MX$10 per line", () => {
    const g = computeGroupOrderPreview({
      lines: [
        { lineId: "a", categoryPriceCents: 50000, extras: [] },
        { lineId: "b", categoryPriceCents: 50000, extras: [] },
      ],
      serviceFeePercent: 11,
      feePresentation: "pass_through",
      feeContext: card,
    });
    const single = computeCheckoutBreakdown({
      listPriceCents: 100000,
      serviceFeePercent: 11,
      feeContext: { ...card, participants: 2 },
    });
    expect(g.totalCents).toBe(single.athleteTotalCents);
  });
});

describe("payment method helpers", () => {
  it("card is always enabled", () => {
    expect(normalizeEnabledPaymentMethods(null)).toEqual(["card"]);
    expect(normalizeEnabledPaymentMethods('["spei","bogus"]')).toEqual(["card", "spei"]);
  });
  it("maps to provider method lists", () => {
    expect(stripePaymentMethodTypes(["card", "oxxo"])).toEqual(["card", "oxxo"]);
    expect(mpExcludedPaymentTypes(["card"]).map((x) => x.id)).toEqual(["ticket", "atm", "bank_transfer"]);
  });
});
