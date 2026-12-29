/**
 * Price stages that close while someone is paying (e.g. "Preventa" → "Regular"):
 *  - which stage replaces a closed one, so checkout can move the runner to the current price;
 *  - when the runner pressed Pay, so a slow bank approval still counts as paid in time;
 *  - hourly cancel of unpaid checkouts priced at a stage that already closed.
 */
import type { Pool, PoolConnection, RowDataPacket } from "mysql2/promise";
import type Stripe from "stripe";
import { getRegistrationWindowError, type RegistrationWindowRow } from "../shared/eventLifecycle.js";
import { currentStageOf } from "../shared/priceTiers.js";
import { CATEGORY_SOLD_COUNT_UNALIASED_SQL } from "./registrationCounts.js";

type Db = Pool | PoolConnection;

export interface ClosedStage {
  /** Registration for the whole event is over (nothing left to move to). */
  eventClosed: boolean;
  /** Closed category id → category now on sale for the same distance, or null. */
  replacements: Record<number, number | null>;
}

interface CheckoutCategories {
  categoryId?: unknown;
  lineItems?: Array<{ categoryId: unknown }> | null;
}

export function checkoutCategoryIds(meta: CheckoutCategories): number[] {
  const raw = meta.lineItems?.length ? meta.lineItems.map((l) => l.categoryId) : [meta.categoryId];
  return [...new Set(raw.map(Number))].filter((id) => Number.isFinite(id) && id > 0);
}

/** Null while every category of this checkout still sells (or has not opened yet). */
export async function closedStageFor(
  db: Db,
  eventId: number,
  meta: CheckoutCategories,
  nowMs: number = Date.now(),
): Promise<ClosedStage | null> {
  const ids = checkoutCategoryIds(meta);
  if (ids.length === 0) return null;
  const [[event]] = await db.query<RowDataPacket[]>(
    `SELECT start_date, end_date, registration_opens_at, registration_closes_at
     FROM events WHERE id = ? LIMIT 1`,
    [eventId],
  );
  if (!event) return null;
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT id, name, price_group, sort_order, capacity, is_active,
            registration_opens_at, registration_closes_at,
            ${CATEGORY_SOLD_COUNT_UNALIASED_SQL} AS sold_count
     FROM event_categories WHERE event_id = ?`,
    [eventId],
  );
  const isClosed = (category: RegistrationWindowRow) =>
    Boolean(getRegistrationWindowError(event as RegistrationWindowRow, category, nowMs)?.code.startsWith("registration_closed"));
  const closed = rows.filter((c) => ids.includes(Number(c.id)) && isClosed(c as RegistrationWindowRow));
  if (closed.length === 0) return null;

  const eventClosed = isClosed({});
  const iso = (v: unknown) => (v == null ? null : new Date(v as string).toISOString());
  const onSale = rows
    .filter((c) => Number(c.is_active) === 1)
    .map((c) => ({
      id: Number(c.id),
      name: String(c.name),
      price_group: c.price_group as string | null,
      sort_order: Number(c.sort_order ?? 0),
      capacity: c.capacity == null ? null : Number(c.capacity),
      sold_count: Number(c.sold_count ?? 0),
      registration_opens_at: iso(c.registration_opens_at),
      registration_closes_at: iso(c.registration_closes_at),
    }));
  const replacements: ClosedStage["replacements"] = {};
  for (const c of closed) {
    replacements[Number(c.id)] = eventClosed ? null : (currentStageOf(Number(c.id), onSale, nowMs)?.id ?? null);
  }
  return { eventClosed, replacements };
}

/**
 * The runner pressed Pay. Records the moment when the stage is still open; returns the closed
 * stage (and records nothing) when it is not. An order that is already confirmed is never refused.
 */
export async function startPaymentInStage(
  pool: Pool,
  pay: { id: number; eventId: number; meta: CheckoutCategories },
  nowMs: number = Date.now(),
): Promise<ClosedStage | null> {
  const closed = await closedStageFor(pool, pay.eventId, pay.meta, nowMs);
  if (closed) {
    const [paid] = await pool.query<RowDataPacket[]>(
      `SELECT id FROM registration_orders WHERE payment_id = ? AND status = 'confirmed' LIMIT 1`,
      [pay.id],
    );
    return paid.length > 0 ? null : closed;
  }
  // Whole seconds, rounded down: MySQL would round 04:59:59.9 up to the closing time.
  await pool.query(`UPDATE payments SET pay_started_at = ? WHERE id = ?`, [
    new Date(Math.floor(nowMs / 1000) * 1000),
    pay.id,
  ]);
  return null;
}

/** A payment pressed this recently may still be at the bank (3-D Secure): leave it alone. */
const IN_PROGRESS_MINUTES = 60;
const CANCEL_BUDGET_MS = 8_000;

/** PaymentIntents nobody has paid and nobody can be paying: safe to cancel. */
export function isUnpaidIntent(pi: Pick<Stripe.PaymentIntent, "status" | "next_action">): boolean {
  return (
    pi.status === "requires_payment_method" ||
    pi.status === "requires_confirmation" ||
    // Abandoned 3-D Secure. Any other requires_action is an issued voucher / bank transfer.
    (pi.status === "requires_action" && pi.next_action?.type === "use_stripe_sdk")
  );
}

export async function cancelClosedStagePayments(deps: {
  pool: Pool;
  stripe: Pick<Stripe, "paymentIntents">;
  /** Limit to one event (tests). */
  eventId?: number;
  nowMs?: number;
}): Promise<{ checked: number; canceled: number }> {
  const { pool, stripe } = deps;
  const startedAt = Date.now();
  const result = { checked: 0, canceled: 0 };
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT p.id, p.event_id, p.stripe_payment_intent_id, p.metadata_json
     FROM payments p
     WHERE p.status IN ('pending', 'processing') AND p.provider = 'stripe'
       AND p.registration_id IS NULL AND p.is_simulation = 0
       AND p.stripe_payment_intent_id IS NOT NULL
       AND COALESCE(p.failure_code, '') <> 'needs_manual_refund'
       AND (p.pay_started_at IS NULL OR p.pay_started_at < NOW() - INTERVAL ${IN_PROGRESS_MINUTES} MINUTE)
       AND NOT EXISTS (SELECT 1 FROM payment_capacity_holds h WHERE h.payment_id = p.id)
       AND NOT EXISTS (SELECT 1 FROM registration_orders o WHERE o.payment_id = p.id AND o.status = 'confirmed')
       ${deps.eventId ? "AND p.event_id = ?" : ""}
     ORDER BY p.id DESC LIMIT 500`,
    deps.eventId ? [deps.eventId] : [],
  );
  const closedCache = new Map<string, boolean>();
  for (const row of rows) {
    if (Date.now() - startedAt > CANCEL_BUDGET_MS) break; // the next hourly run continues
    try {
      const meta = (typeof row.metadata_json === "string" ? JSON.parse(row.metadata_json) : row.metadata_json) ?? {};
      const key = `${row.event_id}:${checkoutCategoryIds(meta).sort().join(",")}`;
      if (!closedCache.has(key)) {
        closedCache.set(key, Boolean(await closedStageFor(pool, Number(row.event_id), meta, deps.nowMs)));
      }
      if (!closedCache.get(key)) continue;
      result.checked += 1;
      const piId = String(row.stripe_payment_intent_id);
      const pi = await stripe.paymentIntents.retrieve(piId);
      if (pi.status !== "canceled") {
        if (!isUnpaidIntent(pi)) continue;
        await stripe.paymentIntents.cancel(piId, { cancellation_reason: "abandoned" });
      }
      // The canceled webhook may have marked the row first; keep the clearer reason either way.
      await pool.query(
        `UPDATE payments SET status = 'failed', failure_code = 'stage_closed',
           failure_message = 'The price stage closed before this checkout was paid'
         WHERE id = ? AND registration_id IS NULL AND stripe_payment_intent_id = ?
           AND (status IN ('pending', 'processing') OR failure_code LIKE 'canceled%')`,
        [row.id, piId],
      );
      await pool.query(
        `DELETE r FROM discount_code_reservations r JOIN payments p ON p.public_uuid = r.payment_public_uuid
         WHERE p.id = ? AND p.status = 'failed'`,
        [row.id],
      );
      result.canceled += 1;
    } catch (err) {
      console.error("[closed-stage] could not cancel payment", { paymentId: row.id }, err);
    }
  }
  return result;
}
