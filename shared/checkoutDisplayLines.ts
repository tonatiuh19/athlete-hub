/**
 * Athlete checkout breakdown lines (single + group checkout, ticket email).
 *
 *   Precio del boleto            (pre-discount list price, extras listed separately)
 *   Cargo por servicio Triboo    (Triboo fee + its IVA)               — v2 fee plans
 *   Procesamiento de pago (…)    (processor fee + its IVA, per method) — v2 fee plans
 *   Comisión por servicio        (single line)                         — legacy % events
 *   Descuento                    (negative)
 *   Total a pagar
 *
 * Lines always add up to `totalCents` (the amount charged): the discounted list price is
 * derived as total − fees, and a fee-side discount is added back to the Triboo / service-fee
 * line so the discount row shows the full code amount once.
 */
import type { FeePresentation } from "./checkoutBreakdown.js";
import type { PaymentMethodKey } from "./feePlans.js";

export interface CheckoutFeePartsInput {
  tribooFeeCents: number;
  tribooFeeIvaCents: number;
  processorFeeCents: number;
  processorFeeIvaCents: number;
  method?: PaymentMethodKey | null;
}

export type CheckoutDisplayLineKind = "ticket" | "triboo_fee" | "processing_fee" | "service_fee" | "discount";

export interface CheckoutDisplayLine {
  kind: CheckoutDisplayLineKind;
  /** Signed: the discount line is negative. */
  cents: number;
  /** processing_fee only. */
  method?: PaymentMethodKey | null;
}

export interface CheckoutDisplayInput {
  feePresentation: FeePresentation | string | null | undefined;
  /** Pre-discount list price of the whole purchase (tickets + extras). */
  listPriceCents: number;
  /** Extras subtotal included in `listPriceCents` (rendered as their own rows by the caller). */
  extrasCents?: number;
  /** Discount amount reported by the server/preview (0 when none). */
  discountAmountCents?: number;
  /** v2 fee parts AFTER discount; null = legacy single service-fee line. */
  feeParts?: CheckoutFeePartsInput | null;
  /** Legacy service fee AFTER discount (ignored when feeParts is set). */
  serviceFeeCents?: number;
  /** Amount charged. */
  totalCents: number;
}

export interface CheckoutDisplayBreakdown {
  lines: CheckoutDisplayLine[];
  totalCents: number;
}

const c = (n: number | null | undefined) => Math.round(Number(n) || 0);

export function buildCheckoutDisplayLines(input: CheckoutDisplayInput): CheckoutDisplayBreakdown {
  const total = Math.max(0, c(input.totalCents));
  const preList = Math.max(0, c(input.listPriceCents));
  const extras = Math.max(0, c(input.extrasCents));
  const ticketCents = Math.max(0, preList - extras);
  const lines: CheckoutDisplayLine[] = [{ kind: "ticket", cents: ticketCents }];

  if (input.feePresentation === "absorb_all") {
    // Fees are inside the price; only a registration-side discount changes what is paid.
    const discount = Math.max(0, preList - total);
    if (discount > 0) lines.push({ kind: "discount", cents: -discount });
    return { lines, totalCents: total };
  }

  const fp = input.feeParts;
  const tribooPost = fp ? c(fp.tribooFeeCents) + c(fp.tribooFeeIvaCents) : 0;
  const processing = fp ? c(fp.processorFeeCents) + c(fp.processorFeeIvaCents) : 0;
  const legacyFeePost = fp ? 0 : Math.max(0, c(input.serviceFeeCents));
  const feesPost = fp ? tribooPost + processing : legacyFeePost;

  const discountedList = total - feesPost;
  const registrationDiscount = Math.max(0, preList - discountedList);
  const feeDiscount = Math.max(0, c(input.discountAmountCents) - registrationDiscount);

  if (fp) {
    lines.push({ kind: "triboo_fee", cents: tribooPost + feeDiscount });
    lines.push({ kind: "processing_fee", cents: processing, method: fp.method ?? null });
  } else if (legacyFeePost + feeDiscount > 0) {
    lines.push({ kind: "service_fee", cents: legacyFeePost + feeDiscount });
  }
  const discount = registrationDiscount + feeDiscount;
  if (discount > 0) lines.push({ kind: "discount", cents: -discount });

  // Server totals are the truth; any residual (e.g. a stale preview) lands on the ticket row
  // so the rows can never disagree with the amount charged.
  const sum = lines.reduce((s, l) => s + l.cents, 0) + extras;
  if (sum !== total) lines[0] = { ...lines[0], cents: lines[0].cents + (total - sum) };
  return { lines, totalCents: total };
}
