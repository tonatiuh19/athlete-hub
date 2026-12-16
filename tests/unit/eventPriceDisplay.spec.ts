import { describe, expect, it } from "vitest";
import {
  displayPriceCents,
  fromPriceCategories,
  isFutureTier,
  minFromPriceCents,
  showsServiceFeeNote,
} from "@shared/eventPriceDisplay";
import { buildCheckoutDisplayLines } from "@shared/checkoutDisplayLines";
import { computeCheckoutBreakdown, applyDiscountToCheckout } from "@shared/checkoutBreakdown";
import { V2_2026_PLAN, type FeeContext } from "@shared/feePlans";
import { parseTicketFeeParts, computeTicketPriceBreakdown, ticketFeeRows, ticketStrings } from "../../server/registrationTicket";

const NOW = Date.parse("2027-03-10T12:00:00Z");
const cat = (
  id: number,
  price: number,
  opens: string | null,
  closes: string | null,
  group: string | null = "10K",
) => ({ id, price_cents: price, price_group: group, registration_opens_at: opens, registration_closes_at: closes });

describe("eventPriceDisplay", () => {
  const preventa = cat(1, 30000, null, "2027-03-01T05:59:59Z");
  const regular = cat(2, 43000, "2027-03-01T06:00:00Z", "2027-04-01T05:59:59Z");
  const late = cat(3, 55000, "2027-04-01T06:00:00Z", null);
  const kids = cat(4, 20000, null, null, null);

  it("drops closed stages and future tiers from Desde", () => {
    expect(fromPriceCategories([preventa, regular, late], NOW).map((c) => c.id)).toEqual([2]);
    expect(minFromPriceCents([preventa, regular, late], NOW)).toBe(43000);
    expect(minFromPriceCents([preventa, regular, late, kids], NOW)).toBe(20000);
  });

  it("first tier announced before sales counts; later ones do not", () => {
    const before = Date.parse("2027-01-01T00:00:00Z");
    const a = cat(1, 30000, "2027-02-01T06:00:00Z", "2027-03-01T05:59:59Z");
    const b = cat(2, 43000, "2027-03-01T06:00:00Z", null);
    expect(isFutureTier(a, [a, b], before)).toBe(false);
    expect(isFutureTier(b, [a, b], before)).toBe(true);
    expect(minFromPriceCents([a, b], before)).toBe(30000);
  });

  it("gap between tiers: next tier hidden, falls back to lowest overall", () => {
    const a = cat(1, 30000, null, "2027-03-01T05:59:59Z");
    const b = cat(2, 43000, "2027-03-20T06:00:00Z", null);
    expect(minFromPriceCents([a, b], NOW)).toBe(30000);
  });

  it("uses list price, never fee-inclusive totals", () => {
    expect(displayPriceCents({ price_cents: 43000 })).toBe(43000);
    expect(minFromPriceCents([], NOW)).toBeNull();
  });

  it("fee note only for paid pass_through", () => {
    expect(showsServiceFeeNote("pass_through", 43000)).toBe(true);
    expect(showsServiceFeeNote(undefined, 43000)).toBe(true);
    expect(showsServiceFeeNote("absorb_all", 43000)).toBe(false);
    expect(showsServiceFeeNote("pass_through", 0)).toBe(false);
  });
});

const ctx = (method: "card" | "oxxo"): FeeContext => ({
  plan: V2_2026_PLAN,
  processor: "stripe",
  method,
  participants: 1,
});
const sum = (r: ReturnType<typeof buildCheckoutDisplayLines>, extras = 0) =>
  r.lines.reduce((s, l) => s + l.cents, 0) + extras;

describe("buildCheckoutDisplayLines", () => {
  for (const method of ["card", "oxxo"] as const) {
    it(`v2 ${method}: split lines sum to the charged total`, () => {
      const b = computeCheckoutBreakdown({
        listPriceCents: 43000,
        serviceFeePercent: 11,
        feePresentation: "pass_through",
        feeContext: ctx(method),
      });
      const r = buildCheckoutDisplayLines({
        feePresentation: "pass_through",
        listPriceCents: 43000,
        feeParts: {
          tribooFeeCents: b.tribooFeeCents!,
          tribooFeeIvaCents: b.tribooFeeIvaCents!,
          processorFeeCents: b.processorFeeCents!,
          processorFeeIvaCents: b.processorFeeIvaCents!,
          method,
        },
        totalCents: b.athleteTotalCents,
      });
      expect(r.lines.map((l) => l.kind)).toEqual(["ticket", "triboo_fee", "processing_fee"]);
      expect(r.lines[0].cents).toBe(43000);
      expect(r.lines[2].method).toBe(method);
      expect(sum(r)).toBe(b.athleteTotalCents);
    });
  }

  it("v2 discounts (registration / fee / total) itemize once and still sum", () => {
    for (const applies_to of ["registration", "service_fee", "total"] as const) {
      const { breakdown: b, discountAmountCents } = applyDiscountToCheckout({
        listPriceCents: 43000,
        serviceFeePercent: 11,
        feePresentation: "pass_through",
        feeContext: ctx("card"),
        discount: { discount_type: "percent", discount_value: 10, applies_to, min_purchase_cents: null },
      });
      const r = buildCheckoutDisplayLines({
        feePresentation: "pass_through",
        listPriceCents: 43000,
        discountAmountCents,
        feeParts: {
          tribooFeeCents: b.tribooFeeCents!,
          tribooFeeIvaCents: b.tribooFeeIvaCents!,
          processorFeeCents: b.processorFeeCents!,
          processorFeeIvaCents: b.processorFeeIvaCents!,
          method: "card",
        },
        totalCents: b.athleteTotalCents,
      });
      expect(r.lines[0].cents).toBe(43000);
      expect(sum(r)).toBe(b.athleteTotalCents);
      expect(r.lines.find((l) => l.kind === "discount")?.cents).toBe(-discountAmountCents);
    }
  });

  it("legacy events fall back to one service-fee line; extras listed separately", () => {
    const r = buildCheckoutDisplayLines({
      feePresentation: "pass_through",
      listPriceCents: 43000 + 15000,
      extrasCents: 15000,
      serviceFeeCents: 6380,
      totalCents: 43000 + 15000 + 6380,
    });
    expect(r.lines.map((l) => [l.kind, l.cents])).toEqual([
      ["ticket", 43000],
      ["service_fee", 6380],
    ]);
    expect(sum(r, 15000)).toBe(64380);
  });

  it("absorb_all shows no fee rows", () => {
    const r = buildCheckoutDisplayLines({ feePresentation: "absorb_all", listPriceCents: 43000, totalCents: 43000 });
    expect(r.lines).toEqual([{ kind: "ticket", cents: 43000 }]);
  });
});

describe("ticket email fee rows", () => {
  it("splits v2 single-registration fees with method label", () => {
    const fp = parseTicketFeeParts(
      JSON.stringify({ triboo_fee_cents: 2000, triboo_fee_iva_cents: 320, processor_fee_cents: 1500, processor_fee_iva_cents: 240, payment_method_type: "oxxo" }),
    );
    const p = computeTicketPriceBreakdown({ priceCents: 43000, serviceFeeCents: 4060, extrasCents: 0, totalCents: 47060, feeParts: fp });
    expect(ticketFeeRows(p, ticketStrings("es"))).toEqual([
      ["Cargo por servicio Triboo", 2320],
      ["Procesamiento de pago (OXXO)", 1740],
    ]);
  });

  it("falls back to one row when parts do not match (group split / legacy)", () => {
    const p = computeTicketPriceBreakdown({ priceCents: 43000, serviceFeeCents: 5000, extrasCents: 0, totalCents: 48000, feeParts: parseTicketFeeParts(null) });
    expect(ticketFeeRows(p, ticketStrings("en"))).toEqual([["Service fee", 5000]]);
  });
});
