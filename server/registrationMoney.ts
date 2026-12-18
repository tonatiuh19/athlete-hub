import type { Pool, RowDataPacket } from "mysql2/promise";
import {
  allocatePaymentMoney,
  noPaymentMoney,
  paymentMoney,
  sumRegistrationMoney,
  type RegistrationMoney,
  type RegistrationMoneyTotals,
} from "../shared/registrationMoney.js";

const CHUNK = 500;
/** Payment statuses that moved money (a pending/failed payment never reached the organizer). */
const MONEY_STATUSES = new Set(["succeeded", "partially_refunded", "refunded"]);

const chunks = <T>(list: T[]) => {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += CHUNK) out.push(list.slice(i, i + CHUNK));
  return out;
};

async function queryIn<T extends RowDataPacket>(
  pool: Pool,
  sql: (placeholders: string) => string,
  ids: number[],
): Promise<T[]> {
  const out: T[] = [];
  for (const part of chunks(ids)) {
    const [rows] = await pool.query<T[]>(sql(part.map(() => "?").join(",")), part);
    out.push(...rows);
  }
  return out;
}

/**
 * Paid / fees / net per registration (see shared/registrationMoney.ts).
 * Group orders split their single payment between ALL their runners, so a runner's share does
 * not change with filters or pagination.
 */
export async function fetchRegistrationMoney(
  pool: Pool,
  registrationIds: number[],
): Promise<Map<number, RegistrationMoney>> {
  const ids = [...new Set(registrationIds.filter((id) => Number.isFinite(id) && id > 0))];
  const result = new Map<number, RegistrationMoney>();
  if (ids.length === 0) return result;

  const regs = await queryIn<RowDataPacket>(
    pool,
    (ph) => `SELECT id, order_id, payment_id, total_cents FROM registrations WHERE id IN (${ph})`,
    ids,
  );

  const orderIds = [...new Set(regs.map((r) => Number(r.order_id)).filter((id) => id > 0))];
  const singles = regs.filter((r) => !(Number(r.order_id) > 0));

  const orders = orderIds.length
    ? await queryIn<RowDataPacket>(pool, (ph) => `SELECT id, payment_id FROM registration_orders WHERE id IN (${ph})`, orderIds)
    : [];
  const siblings = orderIds.length
    ? await queryIn<RowDataPacket>(
        pool,
        (ph) => `SELECT id, order_id, total_cents FROM registrations WHERE order_id IN (${ph}) ORDER BY id`,
        orderIds,
      )
    : [];

  const singleIds = singles.map((r) => Number(r.id));
  const paymentIds = [
    ...new Set(
      [...orders.map((o) => Number(o.payment_id)), ...singles.map((r) => Number(r.payment_id))].filter((id) => id > 0),
    ),
  ];
  const payCols = `p.id, p.registration_id, p.status, p.amount_cents, p.registration_amount_cents,
       CASE WHEN p.triboo_fee_cents IS NULL AND p.triboo_fee_iva_cents IS NULL THEN NULL
            ELSE COALESCE(p.triboo_fee_cents, 0) + COALESCE(p.triboo_fee_iva_cents, 0) END AS triboo_fee_cents,
       CASE WHEN p.processor_fee_actual_cents IS NOT NULL THEN p.processor_fee_actual_cents
            WHEN p.processor_fee_cents IS NULL AND p.processor_fee_iva_cents IS NULL THEN NULL
            ELSE COALESCE(p.processor_fee_cents, 0) + COALESCE(p.processor_fee_iva_cents, 0) END AS processor_fee_cents,
       (SELECT COALESCE(SUM(pr.amount_cents), 0) FROM payment_refunds pr
        WHERE pr.payment_id = p.id AND pr.status = 'succeeded') AS refunded_cents`;
  const payments = [
    ...(paymentIds.length
      ? await queryIn<RowDataPacket>(pool, (ph) => `SELECT ${payCols} FROM payments p WHERE p.id IN (${ph})`, paymentIds)
      : []),
    // Single registrations may only be linked from the payment side.
    ...(singleIds.length
      ? await queryIn<RowDataPacket>(
          pool,
          (ph) => `SELECT ${payCols} FROM payments p WHERE p.registration_id IN (${ph})
                   AND p.status IN ('succeeded', 'partially_refunded', 'refunded')`,
          singleIds,
        )
      : []),
  ];
  const paymentById = new Map(payments.map((p) => [Number(p.id), p]));
  const moneyOf = (p: RowDataPacket) =>
    paymentMoney({
      status: String(p.status),
      amount_cents: Number(p.amount_cents),
      registration_amount_cents: Number(p.registration_amount_cents),
      triboo_fee_cents: p.triboo_fee_cents == null ? null : Number(p.triboo_fee_cents),
      processor_fee_cents: p.processor_fee_cents == null ? null : Number(p.processor_fee_cents),
      refunded_cents: Number(p.refunded_cents ?? 0),
    });

  // Singles: the linked payment if it moved money, else the latest money payment pointing at it.
  for (const r of singles) {
    const id = Number(r.id);
    const linked = paymentById.get(Number(r.payment_id));
    const pay =
      linked && MONEY_STATUSES.has(String(linked.status))
        ? linked
        : payments
            .filter((p) => Number(p.registration_id) === id && MONEY_STATUSES.has(String(p.status)))
            .sort((a, b) => Number(b.id) - Number(a.id))[0];
    result.set(id, pay ? moneyOf(pay) : noPaymentMoney(Number(r.total_cents)));
  }

  // Groups: split the order's payment across every runner of the order.
  const wanted = new Set(ids);
  for (const o of orders) {
    const runners = siblings.filter((s) => Number(s.order_id) === Number(o.id));
    const pay = paymentById.get(Number(o.payment_id));
    if (!pay || !MONEY_STATUSES.has(String(pay.status))) {
      for (const s of runners) {
        if (wanted.has(Number(s.id))) result.set(Number(s.id), noPaymentMoney(Number(s.total_cents)));
      }
      continue;
    }
    const parts = allocatePaymentMoney(
      moneyOf(pay),
      runners.map((s) => Number(s.total_cents)),
    );
    runners.forEach((s, i) => {
      if (wanted.has(Number(s.id))) result.set(Number(s.id), parts[i]);
    });
  }

  // Order linkage pointing at a missing order row.
  for (const r of regs) {
    if (!result.has(Number(r.id))) result.set(Number(r.id), noPaymentMoney(Number(r.total_cents)));
  }
  return result;
}

/** Attach `money` to each row. */
export async function attachRegistrationMoney<T extends { id: number | string }>(
  pool: Pool,
  rows: T[],
): Promise<Array<T & { money: RegistrationMoney }>> {
  const money = await fetchRegistrationMoney(
    pool,
    rows.map((r) => Number(r.id)),
  );
  return rows.map((r) => ({ ...r, money: money.get(Number(r.id)) ?? noPaymentMoney(0) }));
}

/** Totals for every registration matching a filter (not just the current page). */
export async function registrationMoneyTotals(pool: Pool, registrationIds: number[]): Promise<RegistrationMoneyTotals> {
  const money = await fetchRegistrationMoney(pool, registrationIds);
  return sumRegistrationMoney(money.values());
}
