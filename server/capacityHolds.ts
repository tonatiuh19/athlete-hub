import type { Pool, PoolConnection, RowDataPacket } from "mysql2/promise";

/** Hold window for async payments (Stripe OXXO vouchers default to 3 days). */
export const ASYNC_HOLD_DAYS = 3;

/**
 * Active holds on a category, excluding the given athlete's own holds (their pending
 * voucher must not block their own re-checkout). Use inside a SELECT on event_categories.
 */
export function activeHoldsSql(athleteIdParam = "?"): string {
  return `(SELECT COALESCE(SUM(h.quantity), 0) FROM payment_capacity_holds h
    WHERE h.event_category_id = event_categories.id AND h.expires_at > NOW()
      AND h.athlete_id <> ${athleteIdParam})`;
}

export async function activeHoldsForCategory(
  db: Pool | PoolConnection,
  categoryId: number,
  athleteId: number,
): Promise<number> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT COALESCE(SUM(quantity), 0) AS held FROM payment_capacity_holds
     WHERE event_category_id = ? AND expires_at > NOW() AND athlete_id <> ?`,
    [categoryId, athleteId],
  );
  return Number(rows[0]?.held ?? 0);
}

/** Create / refresh holds for every category in a pending payment (idempotent). */
export async function upsertCapacityHolds(
  db: Pool | PoolConnection,
  opts: {
    paymentId: number;
    athleteId: number;
    categoryQuantities: Map<number, number>;
    expiresAt: Date;
  },
): Promise<void> {
  for (const [categoryId, quantity] of opts.categoryQuantities) {
    await db.query(
      `INSERT INTO payment_capacity_holds (payment_id, athlete_id, event_category_id, quantity, expires_at)
       VALUES (?,?,?,?,?)
       ON DUPLICATE KEY UPDATE quantity = VALUES(quantity), expires_at = VALUES(expires_at)`,
      [opts.paymentId, opts.athleteId, categoryId, quantity, opts.expiresAt],
    );
  }
}

export async function releaseCapacityHolds(
  db: Pool | PoolConnection,
  paymentId: number,
): Promise<void> {
  await db.query(`DELETE FROM payment_capacity_holds WHERE payment_id = ?`, [paymentId]);
}

/** Category → quantity from checkout metadata (single or group order). */
export function categoryQuantitiesFromMeta(meta: {
  categoryId: number;
  orderMode?: string;
  lineItems?: Array<{ categoryId: number }>;
}): Map<number, number> {
  const out = new Map<number, number>();
  if (meta.orderMode === "group" && meta.lineItems?.length) {
    for (const line of meta.lineItems) {
      out.set(Number(line.categoryId), (out.get(Number(line.categoryId)) ?? 0) + 1);
    }
  } else {
    out.set(Number(meta.categoryId), 1);
  }
  return out;
}
