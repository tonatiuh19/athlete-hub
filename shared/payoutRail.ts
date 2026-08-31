/** Payout/checkout rail resolution — Stripe vs Mercado Pago vs manual SPEI account. */

export type PayoutRail = "stripe" | "mercadopago" | "manual";

export type MercadoPagoOauthStatus =
  | "not_started"
  | "pending"
  | "ready"
  | "revoked"
  | "error";

export const DEFAULT_MP_SERVICE_FEE_PERCENT = 13;

export function isPayoutRail(value: unknown): value is PayoutRail {
  return value === "stripe" || value === "mercadopago" || value === "manual";
}

/**
 * When event override is set, it wins.
 * Else MP rail uses fixed 13%; Stripe/manual use org percent (default 11%).
 */
export function resolveServiceFeePercentForRail(opts: {
  eventFee?: number | string | null;
  organizerFee?: number | string | null;
  rail: PayoutRail;
  defaultStripePercent?: number;
  defaultMpPercent?: number;
}): number {
  const eventNum =
    opts.eventFee != null && opts.eventFee !== "" ? Number(opts.eventFee) : NaN;
  if (Number.isFinite(eventNum) && eventNum >= 0) return eventNum;

  if (opts.rail === "mercadopago") {
    return opts.defaultMpPercent ?? DEFAULT_MP_SERVICE_FEE_PERCENT;
  }

  const orgNum =
    opts.organizerFee != null && opts.organizerFee !== ""
      ? Number(opts.organizerFee)
      : NaN;
  if (Number.isFinite(orgNum) && orgNum >= 0) return orgNum;
  return opts.defaultStripePercent ?? 11;
}

export type CheckoutRailResolution =
  | { ok: true; rail: PayoutRail; fallback: boolean }
  | { ok: false; code: "organizer_payouts_not_ready"; message: string };

/**
 * Preferred rail if ready; else first other ready rail; else blocked.
 * Simulations should force Stripe/mock and skip this helper.
 */
export function resolveCheckoutRail(opts: {
  preferred: PayoutRail;
  stripeReady: boolean;
  mpReady: boolean;
  manualReady?: boolean;
}): CheckoutRailResolution {
  const preferred = opts.preferred;
  const manualReady = Boolean(opts.manualReady);
  const ready = (rail: PayoutRail) => {
    if (rail === "stripe") return opts.stripeReady;
    if (rail === "mercadopago") return opts.mpReady;
    return manualReady;
  };

  if (ready(preferred)) {
    return { ok: true, rail: preferred, fallback: false };
  }

  const order: PayoutRail[] = ["stripe", "mercadopago", "manual"];
  for (const rail of order) {
    if (rail === preferred) continue;
    if (ready(rail)) {
      return { ok: true, rail, fallback: true };
    }
  }

  return {
    ok: false,
    code: "organizer_payouts_not_ready",
    message: "Registration payments are temporarily unavailable for this event",
  };
}

export function isMercadoPagoReady(
  status: MercadoPagoOauthStatus | string | null | undefined,
): boolean {
  return status === "ready";
}
