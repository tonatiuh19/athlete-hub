/**
 * Price-tier aware sales windows: when a tier of a price group sells out, the next tier goes on
 * sale before its own opening date. Checkout / confirm paths use this so the server agrees with
 * what athletes see on the event page (shared/priceTiers.ts holds the rule).
 */
import type { Pool, PoolConnection, RowDataPacket } from "mysql2/promise";
import { getCategoryWindowStatus } from "../shared/eventLifecycle.js";
import { isTierOpenedEarly } from "../shared/priceTiers.js";
import { CATEGORY_SOLD_COUNT_UNALIASED_SQL } from "./registrationCounts.js";

type Bound = string | Date | null | undefined;
export interface CategoryWindowInput {
  registration_opens_at: Bound;
  registration_closes_at: Bound;
}

const iso = (v: Bound): string | null =>
  v == null ? null : v instanceof Date ? v.toISOString() : String(v);

/**
 * The category's window as checkout should enforce it: unchanged, except a tier opened early by
 * a sold-out predecessor has no opening bound (the event-level window still applies).
 */
export async function tierAdjustedCategoryWindow(
  db: Pool | PoolConnection,
  categoryId: number,
  window: CategoryWindowInput,
  nowMs: number = Date.now(),
): Promise<{ registration_opens_at: string | null; registration_closes_at: string | null }> {
  const base = {
    registration_opens_at: iso(window.registration_opens_at),
    registration_closes_at: iso(window.registration_closes_at),
  };
  if (getCategoryWindowStatus(base, nowMs) !== "not_open") return base;
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT id, name, price_group, sort_order, capacity, registration_opens_at, registration_closes_at,
            ${CATEGORY_SOLD_COUNT_UNALIASED_SQL} AS sold_count
     FROM event_categories
     WHERE is_active = 1 AND price_group IS NOT NULL
       AND event_id = (SELECT event_id FROM event_categories WHERE id = ?)
       AND LOWER(price_group) = (SELECT LOWER(price_group) FROM event_categories WHERE id = ?)`,
    [categoryId, categoryId],
  );
  const siblings = rows.map((r) => ({
    id: Number(r.id),
    name: String(r.name),
    price_group: r.price_group as string,
    sort_order: r.sort_order == null ? null : Number(r.sort_order),
    capacity: r.capacity == null ? null : Number(r.capacity),
    sold_count: Number(r.sold_count ?? 0),
    registration_opens_at: iso(r.registration_opens_at),
    registration_closes_at: iso(r.registration_closes_at),
  }));
  return isTierOpenedEarly(categoryId, siblings, nowMs)
    ? { ...base, registration_opens_at: null }
    : base;
}
