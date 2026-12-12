import type { ResultSetHeader } from "mysql2/promise";

/**
 * In-memory `discount_code_reservations` (server/discountCodes.ts): per-checkout holds on
 * limited coupons, unique per payment_public_uuid. Shared by the scenario DBs so the coupon
 * hold logic (reserve → extend for vouchers → release on confirm / supersede) really runs.
 */
export interface DiscountReservationRow {
  id: number;
  discount_code_id: number;
  payment_public_uuid: string;
  athlete_id: number;
  /** Epoch ms (UTC). */
  expires_at: number;
}

/** Payment columns needed by the `DELETE r … JOIN payments p` statements. */
export interface ReservationPaymentRef {
  id: number;
  public_uuid: string;
  stripe_payment_intent_id?: string | null;
}

export interface DiscountReservationsSqlContext {
  reservations: DiscountReservationRow[];
  payments: ReadonlyArray<ReservationPaymentRef>;
  nextId: () => number;
  now?: () => number;
}

const ok = (affectedRows: number, insertId = 0): [unknown, unknown[]] => [
  { insertId, affectedRows } as ResultSetHeader,
  [],
];

function removeWhere(rows: DiscountReservationRow[], pred: (r: DiscountReservationRow) => boolean): number {
  let removed = 0;
  for (let i = rows.length - 1; i >= 0; i--) {
    if (pred(rows[i])) {
      rows.splice(i, 1);
      removed++;
    }
  }
  return removed;
}

/** MySQL DATETIME string ("YYYY-MM-DD HH:MM:SS", UTC) or Date → epoch ms. */
function toEpochMs(value: unknown): number {
  if (value instanceof Date) return value.getTime();
  const s = String(value ?? "").trim();
  const ms = Date.parse(s.includes("T") ? s : `${s.replace(" ", "T")}Z`);
  return Number.isNaN(ms) ? 0 : ms;
}

/** Returns null when the (normalized, lower-cased) query isn't about reservations. */
export function handleDiscountReservationsScenarioSql(
  q: string,
  params: unknown[],
  ctx: DiscountReservationsSqlContext,
): [unknown, unknown[]] | null {
  if (!q.includes("discount_code_reservations")) return null;
  const now = (ctx.now ?? Date.now)();
  const rows = ctx.reservations;

  if (q.startsWith("select count(*) as n from discount_code_reservations")) {
    const codeId = Number(params[0]);
    const other = params[1];
    const live = rows.filter((r) => r.discount_code_id === codeId && r.expires_at > now);
    const n = q.includes("payment_public_uuid <> ?")
      ? live.filter((r) => r.payment_public_uuid !== String(other)).length
      : q.includes("athlete_id <> ?")
        ? live.filter((r) => r.athlete_id !== Number(other)).length
        : live.length;
    return [[{ n }], []];
  }

  if (q.startsWith("insert into discount_code_reservations")) {
    const [codeId, uuid, athleteId, minutes] = params;
    const expires = now + Number(minutes) * 60_000;
    const existing = rows.find((r) => r.payment_public_uuid === String(uuid));
    if (existing) {
      existing.discount_code_id = Number(codeId);
      existing.expires_at = expires;
      return ok(2, existing.id);
    }
    const id = ctx.nextId();
    rows.push({
      id,
      discount_code_id: Number(codeId),
      payment_public_uuid: String(uuid),
      athlete_id: Number(athleteId),
      expires_at: expires,
    });
    return ok(1, id);
  }

  if (q.startsWith("update discount_code_reservations set expires_at = greatest(expires_at, ?)")) {
    const until = toEpochMs(params[0]);
    let changed = 0;
    for (const r of rows) {
      if (r.payment_public_uuid !== String(params[1])) continue;
      if (until > r.expires_at) {
        r.expires_at = until;
        changed++;
      }
    }
    return ok(changed);
  }

  if (q.startsWith("delete from discount_code_reservations where payment_public_uuid = ?")) {
    return ok(removeWhere(rows, (r) => r.payment_public_uuid === String(params[0])));
  }

  if (q.startsWith("delete r from discount_code_reservations r join payments p")) {
    let match: (p: ReservationPaymentRef) => boolean;
    if (q.includes("where p.id = ?")) {
      match = (p) => p.id === Number(params[0]);
    } else if (q.includes("where p.public_uuid = ? and p.stripe_payment_intent_id = ?")) {
      match = (p) => p.public_uuid === String(params[0]) && p.stripe_payment_intent_id === String(params[1]);
    } else {
      return null;
    }
    const uuids = new Set(ctx.payments.filter(match).map((p) => p.public_uuid));
    return ok(removeWhere(rows, (r) => uuids.has(r.payment_public_uuid)));
  }

  return null;
}
