/**
 * Group order preview — mirrors `validateAndPriceGroupCheckout` on the server:
 * each line = category list price + extras (unit × qty); the service fee and
 * any discount apply to the ORDER subtotal, not per line.
 */
import {
  applyDiscountToCheckout,
  computeCheckoutBreakdown,
  type DiscountAppliesTo,
  type FeePresentation,
} from "./checkoutBreakdown.js";
import type { FeeContext } from "./feePlans.js";

export interface GroupOrderPreviewLineInput {
  lineId: string;
  categoryPriceCents: number;
  extras: Array<{ name: string; quantity: number; unitPriceCents: number }>;
}

export interface GroupOrderPreviewLine {
  lineId: string;
  categoryPriceCents: number;
  extras: Array<{ name: string; quantity: number; totalCents: number }>;
  /** Category + extras, before service fee. */
  listPriceCents: number;
}

export interface GroupOrderDiscountInput {
  discountType: "percent" | "fixed_cents";
  discountValue: number;
  appliesTo: DiscountAppliesTo;
}

export interface GroupOrderPreview {
  lines: GroupOrderPreviewLine[];
  subtotalCents: number;
  serviceFeeCents: number;
  discountAmountCents: number;
  totalCents: number;
  feePresentation: FeePresentation;
  /** v2 fee plans: itemized fee parts after discount (null on legacy events). */
  feeParts: {
    tribooFeeCents: number;
    tribooFeeIvaCents: number;
    processorFeeCents: number;
    processorFeeIvaCents: number;
    method: FeeContext["method"];
  } | null;
  /** Set when a discount cannot apply (e.g. would make the order invalid). */
  discountError: string | null;
}

export function computeGroupOrderPreview(opts: {
  lines: GroupOrderPreviewLineInput[];
  serviceFeePercent: number;
  feePresentation: FeePresentation;
  discount?: GroupOrderDiscountInput | null;
  /** v2 fee plan context; `participants` is overridden with the line count. */
  feeContext?: FeeContext | null;
}): GroupOrderPreview {
  const paidLines = opts.lines.filter(
    (l) => l.categoryPriceCents > 0 || l.extras.some((e) => e.quantity > 0 && e.unitPriceCents > 0),
  ).length;
  const feeContext = opts.feeContext
    ? { ...opts.feeContext, participants: Math.max(1, paidLines) }
    : null;
  const lines: GroupOrderPreviewLine[] = opts.lines.map((line) => {
    const extras = line.extras
      .filter((e) => e.quantity > 0)
      .map((e) => ({
        name: e.name,
        quantity: e.quantity,
        totalCents: Math.max(0, Math.round(e.unitPriceCents)) * e.quantity,
      }));
    const categoryPriceCents = Math.max(0, Math.round(line.categoryPriceCents));
    return {
      lineId: line.lineId,
      categoryPriceCents,
      extras,
      listPriceCents: categoryPriceCents + extras.reduce((s, e) => s + e.totalCents, 0),
    };
  });

  const subtotalCents = lines.reduce((s, l) => s + l.listPriceCents, 0);
  let breakdown = computeCheckoutBreakdown({
    listPriceCents: subtotalCents,
    serviceFeePercent: opts.serviceFeePercent,
    feePresentation: opts.feePresentation,
    feeContext,
  });
  let discountAmountCents = 0;
  let discountError: string | null = null;

  if (opts.discount) {
    try {
      const applied = applyDiscountToCheckout({
        listPriceCents: subtotalCents,
        serviceFeePercent: opts.serviceFeePercent,
        feePresentation: opts.feePresentation,
        feeContext,
        discount: {
          discount_type: opts.discount.discountType,
          discount_value: opts.discount.discountValue,
          applies_to: opts.discount.appliesTo,
          // Minimum purchase is enforced by the server at checkout.
          min_purchase_cents: null,
        },
      });
      breakdown = applied.breakdown;
      discountAmountCents = applied.discountAmountCents;
    } catch (err) {
      discountError = err instanceof Error ? err.message : "Discount not applicable";
    }
  }

  return {
    lines,
    subtotalCents,
    serviceFeeCents: breakdown.serviceFeeCents,
    discountAmountCents,
    totalCents: breakdown.athleteTotalCents,
    feePresentation: opts.feePresentation,
    feeParts:
      breakdown.feeModel === "v2" && feeContext
        ? {
            tribooFeeCents: breakdown.tribooFeeCents ?? 0,
            tribooFeeIvaCents: breakdown.tribooFeeIvaCents ?? 0,
            processorFeeCents: breakdown.processorFeeCents ?? 0,
            processorFeeIvaCents: breakdown.processorFeeIvaCents ?? 0,
            method: feeContext.method,
          }
        : null,
    discountError,
  };
}
