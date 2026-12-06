import type { Pool, PoolConnection, RowDataPacket } from "mysql2/promise";
import {
  feePlanFromRow,
  normalizeEnabledPaymentMethods,
  type FeeContext,
  type FeePlan,
  type PaymentMethodKey,
  type ProcessorKey,
} from "../shared/feePlans.js";
import type { PayoutRail } from "../shared/payoutRail.js";

/** Plans are immutable (edits create a new version), so caching by id is safe. */
const planCache = new Map<number, FeePlan>();

export async function loadFeePlanById(pool: Pool, id: number | null | undefined): Promise<FeePlan | null> {
  const planId = Number(id);
  if (!Number.isFinite(planId) || planId <= 0) return null;
  const cached = planCache.get(planId);
  if (cached) return cached;
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT id, code, version, name, triboo_percent, triboo_fixed_cents, iva_rate, processor_rates_json
     FROM fee_plans WHERE id = ? LIMIT 1`,
    [planId],
  );
  if (rows.length === 0) return null;
  const plan = feePlanFromRow(rows[0]);
  planCache.set(planId, plan);
  return plan;
}

export interface EventFeeSetup {
  plan: FeePlan | null;
  enabledPaymentMethods: PaymentMethodKey[];
}

export async function loadEventFeeSetup(pool: Pool, eventId: number): Promise<EventFeeSetup> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT fee_plan_id, enabled_payment_methods FROM events WHERE id = ? LIMIT 1`,
    [eventId],
  );
  const row = rows[0];
  if (!row) return { plan: null, enabledPaymentMethods: ["card"] };
  return {
    plan: await loadFeePlanById(pool, row.fee_plan_id as number | null),
    enabledPaymentMethods: normalizeEnabledPaymentMethods(row.enabled_payment_methods),
  };
}

/** Plan id stamped on newly created events: organizer custom plan, else platform default. */
export async function resolveFeePlanIdForNewEvent(
  pool: Pool | PoolConnection,
  organizerId: number,
): Promise<number | null> {
  const [orgRows] = await pool.query<RowDataPacket[]>(
    `SELECT o.fee_plan_id FROM organizers o
     JOIN fee_plans fp ON fp.id = o.fee_plan_id AND fp.archived_at IS NULL
     WHERE o.id = ? LIMIT 1`,
    [organizerId],
  );
  if (orgRows[0]?.fee_plan_id) return Number(orgRows[0].fee_plan_id);
  const [defRows] = await pool.query<RowDataPacket[]>(
    `SELECT id FROM fee_plans WHERE is_default = 1 AND archived_at IS NULL
     ORDER BY id DESC LIMIT 1`,
  );
  return defRows[0]?.id ? Number(defRows[0].id) : null;
}

/** Stamp the fee plan on a just-created event (new events use v2 pricing). */
export async function assignFeePlanToNewEvent(
  db: Pool | PoolConnection,
  eventId: number,
  organizerId: number,
): Promise<void> {
  const planId = await resolveFeePlanIdForNewEvent(db, organizerId);
  if (!planId) return;
  await db.query(`UPDATE events SET fee_plan_id = ? WHERE id = ? AND fee_plan_id IS NULL`, [
    planId,
    eventId,
  ]);
}

export async function loadDefaultFeePlan(pool: Pool): Promise<FeePlan | null> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT id FROM fee_plans WHERE is_default = 1 AND archived_at IS NULL ORDER BY id DESC LIMIT 1`,
  );
  return rows[0]?.id ? loadFeePlanById(pool, Number(rows[0].id)) : null;
}

export function processorForRail(rail: PayoutRail | "stripe" | "mercadopago" | "manual"): ProcessorKey {
  return rail === "mercadopago" ? "mercadopago" : "stripe";
}

/** Build the v2 fee context, or null for legacy events. Disabled methods fall back to card. */
export function buildFeeContext(opts: {
  setup: EventFeeSetup;
  rail: PayoutRail | "stripe" | "mercadopago" | "manual";
  method?: PaymentMethodKey | null;
  participants?: number;
}): FeeContext | null {
  if (!opts.setup.plan) return null;
  const processor = processorForRail(opts.rail);
  let method: PaymentMethodKey =
    opts.method && opts.setup.enabledPaymentMethods.includes(opts.method) ? opts.method : "card";
  if (processor === "mercadopago") {
    // Athlete picks the method inside Mercado Pago's checkout, so price at the highest
    // enabled method rate (product decision: "highest rate for all").
    method = highestCostMethod(opts.setup.plan, opts.setup.enabledPaymentMethods);
  }
  return {
    plan: opts.setup.plan,
    processor,
    method,
    participants: Math.max(1, Math.round(opts.participants ?? 1)),
  };
}

function highestCostMethod(plan: FeePlan, enabled: PaymentMethodKey[]): PaymentMethodKey {
  // Compare on a reference ticket so percent vs fixed rates are ranked consistently.
  const ref = 50_000;
  let best: PaymentMethodKey = "card";
  let bestCost = -1;
  for (const m of enabled) {
    const r = plan.processorRates.mercadopago[m];
    const cost = ref * (r.percent / 100) + r.fixedCents;
    if (cost > bestCost) {
      bestCost = cost;
      best = m;
    }
  }
  return best;
}

/** Persist the v2 fee split on a payment row (refunds / CFDI read these, never recompute). */
export async function stampPaymentFeeSnapshot(
  pool: Pool,
  paymentPublicUuid: string,
  breakdown: {
    feeModel?: "legacy" | "v2";
    tribooFeeCents?: number;
    tribooFeeIvaCents?: number;
    processorFeeCents?: number;
    processorFeeIvaCents?: number;
  },
  ctx: FeeContext | null,
): Promise<void> {
  if (!ctx || breakdown.feeModel !== "v2") return;
  await pool.query(
    `UPDATE payments SET fee_plan_id = ?, payment_method_type = ?,
       triboo_fee_cents = ?, triboo_fee_iva_cents = ?,
       processor_fee_cents = ?, processor_fee_iva_cents = ?
     WHERE public_uuid = ?`,
    [
      ctx.plan.id,
      ctx.method,
      breakdown.tribooFeeCents ?? 0,
      breakdown.tribooFeeIvaCents ?? 0,
      breakdown.processorFeeCents ?? 0,
      breakdown.processorFeeIvaCents ?? 0,
      paymentPublicUuid,
    ],
  );
}

export async function listFeePlans(pool: Pool): Promise<RowDataPacket[]> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT fp.*,
            (SELECT COUNT(*) FROM events e WHERE e.fee_plan_id = fp.id AND e.deleted_at IS NULL) AS event_count
     FROM fee_plans fp ORDER BY fp.code ASC, fp.version DESC`,
  );
  return rows;
}
