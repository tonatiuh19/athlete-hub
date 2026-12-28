/** Data behind /voucher/:paymentPublicUuid. The unguessable payment id is the access key. */
import type { Pool, RowDataPacket } from "mysql2/promise";
import type Stripe from "stripe";
import type { OxxoVoucher, OxxoVoucherStatus } from "../shared/oxxoVoucher.js";
import { SUPPORT_EMAIL } from "../shared/siteLegal.js";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Group orders: "2 × 6K, 1 × 12K". Null for a single registration. */
function groupConcept(raw: unknown): string | null {
  const items = (typeof raw === "string" ? JSON.parse(raw) : raw) as Array<{
    categoryName?: string;
  }> | null;
  if (!Array.isArray(items) || items.length === 0) return null;
  const counts = new Map<string, number>();
  for (const { categoryName } of items) {
    if (!categoryName) return null;
    counts.set(categoryName, (counts.get(categoryName) ?? 0) + 1);
  }
  return [...counts].map(([name, n]) => `${n} × ${name}`).join(", ");
}

export async function loadOxxoVoucher(deps: {
  pool: Pool;
  stripeFor: (isSimulation: boolean) => Stripe | null;
  paymentPublicUuid: string;
  nowMs?: number;
}): Promise<OxxoVoucher | null> {
  if (!UUID_RE.test(deps.paymentPublicUuid)) return null;
  const [rows] = await deps.pool.query<RowDataPacket[]>(
    `SELECT p.status, p.failure_code, p.amount_cents, p.is_simulation, p.stripe_payment_intent_id,
            JSON_UNQUOTE(JSON_EXTRACT(p.metadata_json, '$.categoryName')) AS concept,
            JSON_UNQUOTE(JSON_EXTRACT(p.metadata_json, '$.paymentMethod')) AS method,
            JSON_EXTRACT(p.metadata_json, '$.lineItems') AS line_items,
            e.title, e.slug, e.support_email
     FROM payments p
     JOIN events e ON e.id = p.event_id
     WHERE p.public_uuid = ? AND p.provider = 'stripe' LIMIT 1`,
    [deps.paymentPublicUuid],
  );
  const pay = rows[0];
  if (!pay || pay.method !== "oxxo" || !pay.stripe_payment_intent_id)
    return null;

  const base = {
    eventTitle: String(pay.title),
    eventSlug: String(pay.slug),
    concept:
      groupConcept(pay.line_items) ??
      (pay.concept ? String(pay.concept) : null),
    supportEmail: String(pay.support_email || SUPPORT_EMAIL),
    amountCents: Number(pay.amount_cents),
  };
  const closed = (status: OxxoVoucherStatus): OxxoVoucher => ({
    ...base,
    status,
    reference: null,
    expiresAt: null,
    hostedUrl: null,
  });
  // needs_manual_refund: the money arrived; whatever happened next, it must not be paid again.
  if (
    ["succeeded", "refunded", "partially_refunded"].includes(
      String(pay.status),
    ) ||
    pay.failure_code === "needs_manual_refund"
  ) {
    return closed("paid");
  }

  const stripe = deps.stripeFor(Number(pay.is_simulation) === 1);
  if (!stripe) throw new Error("Stripe not configured");
  const pi = await stripe.paymentIntents.retrieve(
    String(pay.stripe_payment_intent_id),
  );
  if (pi.status === "succeeded") return closed("paid");
  if (String(pay.failure_code ?? "").startsWith("superseded"))
    return closed("replaced");
  const details = pi.next_action?.oxxo_display_details;
  const expiresMs = details?.expires_after ? details.expires_after * 1000 : 0;
  if (
    pi.status !== "requires_action" ||
    !details?.number ||
    expiresMs <= (deps.nowMs ?? Date.now())
  ) {
    return closed("expired");
  }
  return {
    ...base,
    // What the store will charge, straight from the charge itself.
    amountCents: pi.amount,
    status: "open",
    reference: details.number,
    expiresAt: new Date(expiresMs).toISOString(),
    hostedUrl: details.hosted_voucher_url ?? null,
  };
}
