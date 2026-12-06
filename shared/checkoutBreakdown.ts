import {
  V2_MIN_PAID_PRICE_CENTS,
  computeV2FeeParts,
  v2PaidPriceTooLow,
  type FeeContext,
} from "./feePlans.js";

/** Platform default service fee % (IVA included in displayed amounts). */
export const DEFAULT_SERVICE_FEE_PERCENT = 11;

/** Mexican IVA rate for informative sub-breakdown only. */
export const MX_IVA_RATE = 0.16;

export type FeePresentation = "pass_through" | "absorb_all";

export type DiscountAppliesTo = "registration" | "service_fee" | "total";

export function isValidFeePresentation(value: unknown): value is FeePresentation {
  return value === "pass_through" || value === "absorb_all";
}

export function resolveFeePresentation(
  eventPresentation?: string | null,
  organizerPresentation?: string | null,
): FeePresentation {
  if (isValidFeePresentation(eventPresentation)) return eventPresentation;
  if (isValidFeePresentation(organizerPresentation)) return organizerPresentation;
  return "pass_through";
}

export function calcServiceFeeCents(priceCents: number, feePercent: number): number {
  if (priceCents <= 0 || feePercent <= 0) return 0;
  return Math.round(priceCents * (feePercent / 100));
}

export function calcDisplayIvaCents(grossCents: number): number {
  if (grossCents <= 0) return 0;
  return Math.round(grossCents * MX_IVA_RATE);
}

export function resolveServiceFeePercent(
  eventFee?: number | string | null,
  organizerFee?: number | string | null,
): number {
  const eventNum = eventFee != null && eventFee !== "" ? Number(eventFee) : NaN;
  if (Number.isFinite(eventNum) && eventNum >= 0) return eventNum;
  const orgNum = organizerFee != null && organizerFee !== "" ? Number(organizerFee) : NaN;
  if (Number.isFinite(orgNum) && orgNum >= 0) return orgNum;
  return DEFAULT_SERVICE_FEE_PERCENT;
}

export interface CheckoutBreakdown {
  mode: FeePresentation;
  /** Category list price — inscription (pass_through) or public sticker (absorb_all). */
  listPriceCents: number;
  serviceFeePercent: number;
  serviceFeeCents: number;
  /** Informative IVA slice(s) for calculator / invoice preview. */
  displayIvaCents: number;
  athleteTotalCents: number;
  /** Organizer economic net after fee + display IVA slice (absorb_all). */
  organizerFiscalNetCents: number;
  /** Stripe transfer to organizer Connect account. */
  stripeOrganizerTransferCents: number;
  stripePlatformFeeCents: number;
  /** CFDI gross amounts (Facturama). */
  organizerCfdiGrossCents: number;
  platformCfdiGrossCents: number;
  /** @deprecated Use listPriceCents */
  inscriptionCents: number;
  /** @deprecated Use athleteTotalCents */
  totalCents: number;
  /** @deprecated Use stripeOrganizerTransferCents (pass_through) or organizerFiscalNetCents (absorb UI) */
  organizerReceivesCents: number;
  /** @deprecated Use stripePlatformFeeCents */
  platformFeeCents: number;
  inscriptionBaseCents: number;
  inscriptionIvaCents: number;
  serviceFeeBaseCents: number;
  serviceFeeIvaCents: number;
  /** "v2" when priced by a fee plan; legacy percentage otherwise. */
  feeModel?: "legacy" | "v2";
  /** v2 only: Triboo commission (before IVA). */
  tribooFeeCents?: number;
  /** v2 only: IVA on Triboo commission. */
  tribooFeeIvaCents?: number;
  /** v2 only: Stripe / Mercado Pago processing fee (before IVA). */
  processorFeeCents?: number;
  /** v2 only: IVA on processing fee. */
  processorFeeIvaCents?: number;
}

export interface CheckoutBreakdownSnapshot {
  mode: FeePresentation;
  listPriceCents: number;
  serviceFeePercent: number;
  serviceFeeCents: number;
  displayIvaCents: number;
  athleteTotalCents: number;
  organizerFiscalNetCents: number;
  stripeOrganizerTransferCents: number;
  stripePlatformFeeCents: number;
  organizerCfdiGrossCents: number;
  platformCfdiGrossCents: number;
  feeModel?: "legacy" | "v2";
  tribooFeeCents?: number;
  tribooFeeIvaCents?: number;
  processorFeeCents?: number;
  processorFeeIvaCents?: number;
}

export function breakdownToSnapshot(b: CheckoutBreakdown): CheckoutBreakdownSnapshot {
  return {
    ...(b.feeModel === "v2"
      ? {
          feeModel: b.feeModel,
          tribooFeeCents: b.tribooFeeCents,
          tribooFeeIvaCents: b.tribooFeeIvaCents,
          processorFeeCents: b.processorFeeCents,
          processorFeeIvaCents: b.processorFeeIvaCents,
        }
      : {}),
    mode: b.mode,
    listPriceCents: b.listPriceCents,
    serviceFeePercent: b.serviceFeePercent,
    serviceFeeCents: b.serviceFeeCents,
    displayIvaCents: b.displayIvaCents,
    athleteTotalCents: b.athleteTotalCents,
    organizerFiscalNetCents: b.organizerFiscalNetCents,
    stripeOrganizerTransferCents: b.stripeOrganizerTransferCents,
    stripePlatformFeeCents: b.stripePlatformFeeCents,
    organizerCfdiGrossCents: b.organizerCfdiGrossCents,
    platformCfdiGrossCents: b.platformCfdiGrossCents,
  };
}

function ivaPartsFromGrossCents(grossCents: number): { baseCents: number; ivaCents: number } {
  if (grossCents <= 0) return { baseCents: 0, ivaCents: 0 };
  const baseCents = Math.round(grossCents / (1 + MX_IVA_RATE));
  return { baseCents, ivaCents: grossCents - baseCents };
}

function attachLegacyFields(
  partial: Omit<
    CheckoutBreakdown,
    | "inscriptionCents"
    | "totalCents"
    | "organizerReceivesCents"
    | "platformFeeCents"
    | "inscriptionBaseCents"
    | "inscriptionIvaCents"
    | "serviceFeeBaseCents"
    | "serviceFeeIvaCents"
  >,
): CheckoutBreakdown {
  const inscriptionIva = ivaPartsFromGrossCents(partial.organizerCfdiGrossCents);
  const feeIva = ivaPartsFromGrossCents(partial.platformCfdiGrossCents);
  return {
    ...partial,
    inscriptionCents: partial.listPriceCents,
    totalCents: partial.athleteTotalCents,
    organizerReceivesCents:
      partial.mode === "absorb_all"
        ? partial.organizerFiscalNetCents
        : partial.stripeOrganizerTransferCents,
    platformFeeCents: partial.stripePlatformFeeCents,
    inscriptionBaseCents: inscriptionIva.baseCents,
    inscriptionIvaCents: inscriptionIva.ivaCents,
    serviceFeeBaseCents: feeIva.baseCents,
    serviceFeeIvaCents: feeIva.ivaCents,
  };
}

export function validateCheckoutBreakdown(b: CheckoutBreakdown): string | null {
  if (b.organizerFiscalNetCents < 0) {
    return "Price too low for fee and IVA absorption";
  }
  if (b.athleteTotalCents > 0 && b.stripeOrganizerTransferCents < 0) {
    return "Invalid checkout breakdown";
  }
  return null;
}

/** Athlete-facing checkout total for a category list/sticker price. */
export function athleteFacingTotalCents(
  listPriceCents: number,
  serviceFeePercent: number,
  feePresentation: FeePresentation,
  feeContext?: FeeContext | null,
): number {
  return computeCheckoutBreakdown({
    listPriceCents,
    serviceFeePercent,
    feePresentation,
    feeContext,
  }).athleteTotalCents;
}

/** Category + add-ons combined into one checkout breakdown (discount applies to category only). */
export function computeCheckoutWithExtras(opts: {
  categoryListPriceCents: number;
  extrasSubtotalCents: number;
  serviceFeePercent: number;
  feePresentation?: FeePresentation;
  feeContext?: FeeContext | null;
}): CheckoutBreakdown & { extrasSubtotalCents: number; categoryListPriceCents: number } {
  const categoryListPriceCents = Math.max(0, Math.round(opts.categoryListPriceCents));
  const extrasSubtotalCents = Math.max(0, Math.round(opts.extrasSubtotalCents));
  const combinedList = categoryListPriceCents + extrasSubtotalCents;
  return {
    ...computeCheckoutBreakdown({
      listPriceCents: combinedList,
      serviceFeePercent: opts.serviceFeePercent,
      feePresentation: opts.feePresentation,
      feeContext: opts.feeContext,
    }),
    extrasSubtotalCents,
    categoryListPriceCents,
  };
}

/**
 * Adds extras to a single-category breakdown that may carry a discount.
 * The discount is computed on the category alone: its registration part is
 * already in `discountedListPriceCents`, and any fee part (applies_to
 * `service_fee`, or the remainder of `total`) is taken off the combined fee
 * here — recomputing the fee for registration + extras would otherwise drop it.
 */
export function computeDiscountedCheckoutWithExtras(opts: {
  /** Category list price before the discount. */
  categoryListPriceCents: number;
  /** Category list price after `applyDiscountToCheckout` (equal to the above without one). */
  discountedListPriceCents: number;
  discountAmountCents: number;
  extrasSubtotalCents: number;
  serviceFeePercent: number;
  feePresentation?: FeePresentation;
  feeContext?: FeeContext | null;
}): CheckoutBreakdown & { extrasSubtotalCents: number; categoryListPriceCents: number } {
  const combined = computeCheckoutWithExtras({
    categoryListPriceCents: opts.discountedListPriceCents,
    extrasSubtotalCents: opts.extrasSubtotalCents,
    serviceFeePercent: opts.serviceFeePercent,
    feePresentation: opts.feePresentation,
    feeContext: opts.feeContext,
  });
  const registrationPortion = Math.max(
    0,
    Math.round(opts.categoryListPriceCents) - Math.round(opts.discountedListPriceCents),
  );
  const feePortion = Math.max(0, Math.round(opts.discountAmountCents) - registrationPortion);
  if (feePortion === 0) return combined;

  if (opts.feeContext) {
    const tribooTotal = (combined.tribooFeeCents ?? 0) + (combined.tribooFeeIvaCents ?? 0);
    return {
      ...computeCheckoutBreakdown({
        listPriceCents: combined.listPriceCents,
        serviceFeePercent: opts.serviceFeePercent,
        feePresentation: opts.feePresentation,
        feeContext: opts.feeContext,
        tribooTotalOverrideCents: Math.max(0, tribooTotal - feePortion),
      }),
      extrasSubtotalCents: combined.extrasSubtotalCents,
      categoryListPriceCents: combined.categoryListPriceCents,
    };
  }

  const fee = Math.max(0, combined.serviceFeeCents - feePortion);
  const list = combined.listPriceCents;
  const adjusted =
    combined.mode === "absorb_all"
      ? {
          stripeOrganizerTransferCents: list - fee,
          organizerCfdiGrossCents: list - fee,
          organizerFiscalNetCents: list - fee - combined.displayIvaCents,
          athleteTotalCents: list,
        }
      : { athleteTotalCents: list + fee };
  return {
    ...attachLegacyFields({
      ...combined,
      serviceFeeCents: fee,
      stripePlatformFeeCents: fee,
      platformCfdiGrossCents: fee,
      ...adjusted,
    }),
    extrasSubtotalCents: combined.extrasSubtotalCents,
    categoryListPriceCents: combined.categoryListPriceCents,
  };
}

export function validatePaidCategoryPricing(opts: {
  name: string;
  priceCents: number;
  serviceFeePercent: number;
  feePresentation: FeePresentation;
  feeContext?: FeeContext | null;
}): string | null {
  if (opts.priceCents <= 0) return null;
  if (opts.feeContext && v2PaidPriceTooLow(opts.priceCents)) {
    return `Category "${opts.name}": paid tickets must be at least $${V2_MIN_PAID_PRICE_CENTS / 100} MXN`;
  }
  const breakdown = computeCheckoutBreakdown({
    listPriceCents: opts.priceCents,
    serviceFeePercent: opts.serviceFeePercent,
    feePresentation: opts.feePresentation,
    feeContext: opts.feeContext,
  });
  const err = validateCheckoutBreakdown(breakdown);
  if (!err) return null;
  return `Category "${opts.name}": ${err}`;
}

export function computeCheckoutBreakdown(opts: {
  listPriceCents?: number;
  serviceFeePercent: number;
  feePresentation?: FeePresentation;
  /** @deprecated Use listPriceCents */
  inscriptionCents?: number;
  /** When set, price with a v2 fee plan instead of `serviceFeePercent`. */
  feeContext?: FeeContext | null;
  /** v2 only: Triboo total (fee + IVA) after a fee-side discount. */
  tribooTotalOverrideCents?: number;
}): CheckoutBreakdown {
  const listPriceCents = Math.max(
    0,
    Math.round(opts.listPriceCents ?? opts.inscriptionCents ?? 0),
  );
  const serviceFeePercent = Math.max(0, opts.serviceFeePercent);
  const mode = opts.feePresentation ?? "pass_through";

  if (opts.feeContext) {
    return computeV2Breakdown(
      listPriceCents,
      mode,
      opts.feeContext,
      opts.tribooTotalOverrideCents,
    );
  }

  if (mode === "absorb_all") {
    const serviceFeeCents = calcServiceFeeCents(listPriceCents, serviceFeePercent);
    const displayIvaCents = calcDisplayIvaCents(listPriceCents);
    const athleteTotalCents = listPriceCents;
    const stripePlatformFeeCents = serviceFeeCents;
    const stripeOrganizerTransferCents = listPriceCents - serviceFeeCents;
    const organizerFiscalNetCents = listPriceCents - serviceFeeCents - displayIvaCents;

    return attachLegacyFields({
      mode,
      listPriceCents,
      serviceFeePercent,
      serviceFeeCents,
      displayIvaCents,
      athleteTotalCents,
      organizerFiscalNetCents,
      stripeOrganizerTransferCents,
      stripePlatformFeeCents,
      organizerCfdiGrossCents: stripeOrganizerTransferCents,
      platformCfdiGrossCents: stripePlatformFeeCents,
    });
  }

  const serviceFeeCents = calcServiceFeeCents(listPriceCents, serviceFeePercent);
  const athleteTotalCents = listPriceCents + serviceFeeCents;
  const displayIvaCents = calcDisplayIvaCents(listPriceCents) + calcDisplayIvaCents(serviceFeeCents);

  return attachLegacyFields({
    mode,
    listPriceCents,
    serviceFeePercent,
    serviceFeeCents,
    displayIvaCents,
    athleteTotalCents,
    organizerFiscalNetCents: listPriceCents,
    stripeOrganizerTransferCents: listPriceCents,
    stripePlatformFeeCents: serviceFeeCents,
    organizerCfdiGrossCents: listPriceCents,
    platformCfdiGrossCents: serviceFeeCents,
  });
}

function computeV2Breakdown(
  listPriceCents: number,
  mode: FeePresentation,
  ctx: FeeContext,
  tribooTotalOverrideCents?: number,
): CheckoutBreakdown {
  const parts = computeV2FeeParts({
    listPriceCents,
    feePresentation: mode,
    ctx,
    tribooTotalOverrideCents,
  });
  const platformCut = parts.platformCutCents;
  const effectivePercent =
    listPriceCents > 0 ? Math.round((platformCut / listPriceCents) * 10000) / 100 : 0;
  const ivaCents = parts.tribooFeeIvaCents + parts.processorFeeIvaCents;
  const base = attachLegacyFields({
    mode,
    listPriceCents,
    serviceFeePercent: effectivePercent,
    serviceFeeCents: platformCut,
    displayIvaCents: ivaCents,
    athleteTotalCents: parts.athleteTotalCents,
    organizerFiscalNetCents: parts.organizerReceivesCents,
    stripeOrganizerTransferCents: parts.organizerReceivesCents,
    stripePlatformFeeCents: platformCut,
    organizerCfdiGrossCents: parts.organizerReceivesCents,
    platformCfdiGrossCents: platformCut,
  });
  return {
    ...base,
    serviceFeeBaseCents: parts.tribooFeeCents + parts.processorFeeCents,
    serviceFeeIvaCents: ivaCents,
    feeModel: "v2",
    tribooFeeCents: parts.tribooFeeCents,
    tribooFeeIvaCents: parts.tribooFeeIvaCents,
    processorFeeCents: parts.processorFeeCents,
    processorFeeIvaCents: parts.processorFeeIvaCents,
  };
}

/** v2 discount application — fee-side discounts only reduce the Triboo part. */
function applyDiscountToV2Checkout(opts: {
  listPriceCents: number;
  serviceFeePercent: number;
  feePresentation: FeePresentation;
  feeContext: FeeContext;
  discount: {
    discount_type: "percent" | "fixed_cents";
    discount_value: number;
    applies_to: DiscountAppliesTo;
    min_purchase_cents: number | null;
  };
}): { breakdown: CheckoutBreakdown; discountAmountCents: number } {
  const ctx = opts.feeContext;
  const mode = opts.feePresentation;
  const base = computeV2Breakdown(opts.listPriceCents, mode, ctx);
  const { discount } = opts;
  const minCents = discount.min_purchase_cents != null ? Number(discount.min_purchase_cents) : null;
  const tribooTotal = (base.tribooFeeCents ?? 0) + (base.tribooFeeIvaCents ?? 0);
  let breakdown: CheckoutBreakdown;
  let discountAmountCents: number;

  if (discount.applies_to === "registration") {
    if (minCents != null && base.listPriceCents < minCents) {
      throw new Error("Minimum purchase not met for this discount");
    }
    discountAmountCents = computeDiscountAmountCents(
      base.listPriceCents,
      discount.discount_type,
      Number(discount.discount_value),
    );
    breakdown = computeV2Breakdown(
      Math.max(0, base.listPriceCents - discountAmountCents),
      mode,
      ctx,
    );
  } else if (discount.applies_to === "service_fee") {
    if (minCents != null && tribooTotal < minCents) {
      throw new Error("Minimum purchase not met for this discount");
    }
    discountAmountCents = computeDiscountAmountCents(
      tribooTotal,
      discount.discount_type,
      Number(discount.discount_value),
    );
    breakdown = computeV2Breakdown(
      base.listPriceCents,
      mode,
      ctx,
      tribooTotal - discountAmountCents,
    );
  } else {
    if (minCents != null && base.athleteTotalCents < minCents) {
      throw new Error("Minimum purchase not met for this discount");
    }
    discountAmountCents = computeDiscountAmountCents(
      base.athleteTotalCents,
      discount.discount_type,
      Number(discount.discount_value),
    );
    if (mode === "absorb_all") {
      breakdown = computeV2Breakdown(
        Math.max(0, base.listPriceCents - discountAmountCents),
        mode,
        ctx,
      );
    } else {
      const fromReg = Math.min(base.listPriceCents, discountAmountCents);
      const list = base.listPriceCents - fromReg;
      const remainder = discountAmountCents - fromReg;
      const listOnly = computeV2Breakdown(list, mode, ctx);
      const listTriboo = (listOnly.tribooFeeCents ?? 0) + (listOnly.tribooFeeIvaCents ?? 0);
      // Fee-side remainder can only consume the Triboo part (processor fees are owed).
      discountAmountCents = fromReg + Math.min(remainder, listTriboo);
      breakdown =
        remainder > 0
          ? computeV2Breakdown(list, mode, ctx, Math.max(0, listTriboo - remainder))
          : listOnly;
    }
  }

  const validationError = validateCheckoutBreakdown(breakdown);
  if (validationError) throw new Error(validationError);
  return { breakdown, discountAmountCents };
}

function computeDiscountAmountCents(
  baseCents: number,
  discountType: "percent" | "fixed_cents",
  discountValue: number,
): number {
  if (baseCents <= 0) return 0;
  if (discountType === "percent") {
    return Math.min(baseCents, Math.round(baseCents * (discountValue / 100)));
  }
  return Math.min(baseCents, Math.round(discountValue));
}

export function applyDiscountToCheckout(opts: {
  listPriceCents: number;
  serviceFeePercent: number;
  feePresentation: FeePresentation;
  feeContext?: FeeContext | null;
  discount: {
    discount_type: "percent" | "fixed_cents";
    discount_value: number;
    applies_to: DiscountAppliesTo;
    min_purchase_cents: number | null;
  };
}): {
  breakdown: CheckoutBreakdown;
  discountAmountCents: number;
} {
  if (opts.feeContext) {
    return applyDiscountToV2Checkout({ ...opts, feeContext: opts.feeContext });
  }
  const base = computeCheckoutBreakdown({
    listPriceCents: opts.listPriceCents,
    serviceFeePercent: opts.serviceFeePercent,
    feePresentation: opts.feePresentation,
  });

  let discountAmountCents = 0;
  let adjustedList = base.listPriceCents;
  let adjustedFee = base.serviceFeeCents;

  const { discount } = opts;

  if (discount.applies_to === "registration") {
    const regBase = base.listPriceCents;
    if (discount.min_purchase_cents != null && regBase < Number(discount.min_purchase_cents)) {
      throw new Error("Minimum purchase not met for this discount");
    }
    discountAmountCents = computeDiscountAmountCents(
      regBase,
      discount.discount_type,
      Number(discount.discount_value),
    );
    adjustedList = Math.max(0, base.listPriceCents - discountAmountCents);
  } else if (discount.applies_to === "service_fee") {
    const feeBase = base.serviceFeeCents;
    if (discount.min_purchase_cents != null && feeBase < Number(discount.min_purchase_cents)) {
      throw new Error("Minimum purchase not met for this discount");
    }
    discountAmountCents = computeDiscountAmountCents(
      feeBase,
      discount.discount_type,
      Number(discount.discount_value),
    );
    adjustedFee = Math.max(0, base.serviceFeeCents - discountAmountCents);
    const breakdown = computeCheckoutBreakdown({
      listPriceCents: adjustedList,
      serviceFeePercent: opts.serviceFeePercent,
      feePresentation: opts.feePresentation,
    });
    if (opts.feePresentation === "absorb_all") {
      return {
        breakdown: attachLegacyFields({
          ...breakdown,
          serviceFeeCents: adjustedFee,
          stripePlatformFeeCents: adjustedFee,
          platformCfdiGrossCents: adjustedFee,
          stripeOrganizerTransferCents: breakdown.listPriceCents - adjustedFee,
          organizerCfdiGrossCents: breakdown.listPriceCents - adjustedFee,
          organizerFiscalNetCents:
            breakdown.listPriceCents - adjustedFee - breakdown.displayIvaCents,
          athleteTotalCents: breakdown.listPriceCents,
        }),
        discountAmountCents,
      };
    }
    return {
      breakdown: attachLegacyFields({
        ...breakdown,
        serviceFeeCents: adjustedFee,
        stripePlatformFeeCents: adjustedFee,
        platformCfdiGrossCents: adjustedFee,
        athleteTotalCents: breakdown.listPriceCents + adjustedFee,
      }),
      discountAmountCents,
    };
  } else {
    const totalBase = base.athleteTotalCents;
    if (discount.min_purchase_cents != null && totalBase < Number(discount.min_purchase_cents)) {
      throw new Error("Minimum purchase not met for this discount");
    }
    discountAmountCents = computeDiscountAmountCents(
      totalBase,
      discount.discount_type,
      Number(discount.discount_value),
    );
    if (opts.feePresentation === "absorb_all") {
      adjustedList = Math.max(0, base.listPriceCents - discountAmountCents);
    } else {
      const fromReg = Math.min(base.listPriceCents, discountAmountCents);
      adjustedList = base.listPriceCents - fromReg;
      const remainder = discountAmountCents - fromReg;
      adjustedFee = Math.max(0, base.serviceFeeCents - remainder);
      const breakdown = computeCheckoutBreakdown({
        listPriceCents: adjustedList,
        serviceFeePercent: opts.serviceFeePercent,
        feePresentation: opts.feePresentation,
      });
      return {
        breakdown: attachLegacyFields({
          ...breakdown,
          serviceFeeCents: adjustedFee,
          stripePlatformFeeCents: adjustedFee,
          platformCfdiGrossCents: adjustedFee,
          athleteTotalCents: adjustedList + adjustedFee,
        }),
        discountAmountCents,
      };
    }
  }

  const breakdown = computeCheckoutBreakdown({
    listPriceCents: adjustedList,
    serviceFeePercent: opts.serviceFeePercent,
    feePresentation: opts.feePresentation,
  });
  const validationError = validateCheckoutBreakdown(breakdown);
  if (validationError) {
    throw new Error(validationError);
  }
  return { breakdown, discountAmountCents };
}

export function formatMxnFromCents(cents: number): string {
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
    minimumFractionDigits: 2,
  }).format(cents / 100);
}
