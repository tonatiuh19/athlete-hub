/**
 * Payments Stripe collected that never became a registration: alert email and hourly safety net.
 */
import type { Pool, RowDataPacket } from "mysql2/promise";
import type Stripe from "stripe";
import { escapeHtml } from "../shared/eventBroadcastEmail.js";

/** Longer than Stripe's own retry gaps, short enough to stay a handful of API pages. */
export const RECONCILE_LOOKBACK_SECONDS = 3 * 24 * 60 * 60;
/** Vercel stops the function at 30s; the next hourly run continues. */
const RECONCILE_BUDGET_MS = 20_000;

export interface ReconcileResult {
  checked: number;
  recovered: number;
  failed: number;
}

export async function reconcilePaidPayments(deps: {
  pool: Pool;
  stripe: Stripe;
  finalize: (paymentPublicUuid: string, pi: Stripe.PaymentIntent) => Promise<{ success: boolean }>;
  nowMs?: number;
}): Promise<ReconcileResult> {
  const { pool, stripe, finalize } = deps;
  const startedAt = Date.now();
  const since = Math.floor((deps.nowMs ?? startedAt) / 1000) - RECONCILE_LOOKBACK_SECONDS;
  const paid = new Map<string, string>();
  // By event time, not PaymentIntent age: a voucher can be paid days after it was created.
  for await (const event of stripe.events.list({
    type: "payment_intent.succeeded",
    created: { gte: since },
    limit: 100,
  })) {
    const pi = event.data.object as Stripe.PaymentIntent;
    const uuid = pi.metadata?.payment_public_uuid;
    if (uuid) paid.set(uuid, pi.id);
  }
  const result: ReconcileResult = { checked: paid.size, recovered: 0, failed: 0 };
  if (paid.size === 0) return result;

  const uuids = [...paid.keys()];
  // 5 minutes of grace so it never competes with a webhook that is still running.
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT public_uuid FROM payments
     WHERE public_uuid IN (${uuids.map(() => "?").join(", ")})
       AND provider = 'stripe' AND registration_id IS NULL
       AND status IN ('pending', 'processing', 'failed')
       AND COALESCE(failure_code, '') <> 'needs_manual_refund'
       AND updated_at < NOW() - INTERVAL 5 MINUTE`,
    uuids,
  );
  for (const row of rows) {
    if (Date.now() - startedAt > RECONCILE_BUDGET_MS) break;
    const uuid = String(row.public_uuid);
    try {
      // Fresh copy: the event is a snapshot, the charge may have been refunded since.
      const pi = await stripe.paymentIntents.retrieve(paid.get(uuid)!, { expand: ["latest_charge"] });
      const charge = pi.latest_charge as Stripe.Charge | null;
      if (pi.status !== "succeeded" || (charge?.amount_refunded ?? 0) > 0) continue;
      const done = await finalize(uuid, { ...pi, latest_charge: charge?.id ?? null });
      if (done.success) result.recovered += 1;
      else result.failed += 1;
    } catch (err) {
      result.failed += 1;
      console.error("[reconcile-payments] failed", { uuid }, err);
    }
  }
  if (rows.length > 0) console.error("[reconcile-payments] paid without registration", result);
  return result;
}

/** Internal notice (Triboo team, Spanish only). */
export function buildPaidUnregisteredAlertEmail(p: {
  to: string;
  eventTitle: string;
  athleteName: string;
  athleteEmail: string;
  amountCents: number;
  method: string;
  reason: string;
  paymentId: number;
  paymentIntentId: string;
}): { to: string; subject: string; html: string; text: string } {
  const amount = `$${(p.amountCents / 100).toFixed(2)} MXN`;
  const lines: Array<[string, string]> = [
    ["Evento", p.eventTitle],
    ["Persona", `${p.athleteName} <${p.athleteEmail}>`],
    ["Monto", `${amount} (${p.method})`],
    ["Motivo", p.reason],
    ["Pago", `#${p.paymentId} · ${p.paymentIntentId}`],
  ];
  const intro = "Recibimos este pago pero no se creó la inscripción. Hay que inscribir a la persona o devolverle su dinero.";
  return {
    to: p.to,
    subject: `Pago recibido sin inscripción: ${amount} · ${p.eventTitle}`,
    text: [intro, "", ...lines.map(([k, v]) => `${k}: ${v}`)].join("\n"),
    html: `<p>${intro}</p><ul>${lines.map(([k, v]) => `<li><strong>${k}:</strong> ${escapeHtml(v)}</li>`).join("")}</ul>`,
  };
}
