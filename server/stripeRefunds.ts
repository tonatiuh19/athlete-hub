import type Stripe from "stripe";

type PaymentRefundRow = {
  stripe_payment_intent_id: string | null;
  stripe_transfer_id?: string | null;
  metadata_json?: unknown;
  /** v2 fee plan snapshot: when set, only the Triboo fee + IVA is returned to the organizer. */
  fee_plan_id?: number | null;
};

function parseConnectChargeMode(metadata: unknown): string | null {
  if (!metadata) return null;
  try {
    const parsed =
      typeof metadata === "string" ? (JSON.parse(metadata) as Record<string, unknown>) : metadata;
    const mode = (parsed as Record<string, unknown>)?.connect_charge_mode;
    return typeof mode === "string" ? mode : null;
  } catch {
    return null;
  }
}

/** Destination Connect charges need transfer/fee reversal; platform charges do not. */
export function isConnectDestinationPayment(payment: PaymentRefundRow): boolean {
  if (payment.stripe_transfer_id) return true;
  return parseConnectChargeMode(payment.metadata_json) === "destination";
}

export function buildStripeRefundParams(
  paymentIntentId: string,
  payment: PaymentRefundRow,
): Stripe.RefundCreateParams {
  if (isConnectDestinationPayment(payment)) {
    return {
      payment_intent: paymentIntentId,
      reverse_transfer: true,
      // v2: the platform cut includes Stripe's processing fee, which Stripe keeps on refunds.
      // Return only the Triboo part separately (see v2TribooFeeRefundCents) — the organizer
      // absorbs processing. Legacy: return the whole application fee as before.
      refund_application_fee: payment.fee_plan_id == null,
    };
  }
  return { payment_intent: paymentIntentId };
}

/** v2: amount of the application fee to return to the organizer on a full refund. */
export function v2TribooFeeRefundCents(payment: {
  fee_plan_id?: number | null;
  triboo_fee_cents?: number | null;
  triboo_fee_iva_cents?: number | null;
}): number {
  if (payment.fee_plan_id == null) return 0;
  return Math.max(0, Number(payment.triboo_fee_cents ?? 0) + Number(payment.triboo_fee_iva_cents ?? 0));
}

/** Stripe can't refund OXXO via API and SPEI refunds need bank instructions — refund manually. */
export function requiresManualRefund(paymentMethodType: string | null | undefined): boolean {
  return paymentMethodType === "oxxo" || paymentMethodType === "spei";
}
