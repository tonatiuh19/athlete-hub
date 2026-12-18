/**
 * What each registration really paid and what the organizer keeps from it.
 *
 * Money lives on `payments`, not on `registrations`:
 * - A single registration has its own payment.
 * - A group order has ONE payment for every runner, so it is split between the runners in
 *   proportion to each runner's own total (largest-remainder, so the parts add up to the cent).
 *   `registrations.total_cents` cannot be summed for groups: fee rounding per runner makes the
 *   sum a few pesos higher than the real charge.
 *
 * Net matches the event finance summary and the bank deposits:
 *   net = paid − refunded − Triboo fee − processing fee
 * - Triboo fee is returned on a full refund; processing fees never are (the processor keeps them),
 *   so a fully refunded registration nets −processing fee.
 * - Legacy payments (before per-fee columns) only know the total service fee: it is taken as the
 *   Triboo fee, which keeps net = registration amount, as it was paid out.
 */

export type RegistrationMoneyState = "paid" | "refunded" | "partially_refunded" | "unpaid" | "free";

export interface RegistrationMoney {
  state: RegistrationMoneyState;
  /** Charged to the athlete for this registration (its share of a group charge). */
  paid_cents: number;
  refunded_cents: number;
  /** Triboo fee incl. IVA. */
  triboo_fee_cents: number;
  /** Card / OXXO / SPEI processing fee incl. IVA. */
  processor_fee_cents: number;
  /** What the organizer keeps. Can be negative on a refund (processing fee is not returned). */
  net_cents: number;
}

export interface RegistrationMoneyTotals {
  count: number;
  paid_cents: number;
  refunded_cents: number;
  triboo_fee_cents: number;
  processor_fee_cents: number;
  net_cents: number;
}

/** One payment row as read from the DB (fee columns already include their IVA). */
export interface RegistrationMoneyPaymentRow {
  status: string;
  amount_cents: number;
  registration_amount_cents: number;
  /** triboo_fee_cents + triboo_fee_iva_cents, or null on legacy payments. */
  triboo_fee_cents: number | null;
  /** processor_fee_cents + processor_fee_iva_cents, or null on legacy payments. */
  processor_fee_cents: number | null;
  /** Sum of succeeded payment_refunds. */
  refunded_cents: number;
}

const MONEY_KEYS = ["paid_cents", "refunded_cents", "triboo_fee_cents", "processor_fee_cents", "net_cents"] as const;

const int = (v: unknown) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? n : 0;
};

export const EMPTY_REGISTRATION_MONEY_TOTALS: RegistrationMoneyTotals = {
  count: 0,
  paid_cents: 0,
  refunded_cents: 0,
  triboo_fee_cents: 0,
  processor_fee_cents: 0,
  net_cents: 0,
};

export function noPaymentMoney(registrationTotalCents: number): RegistrationMoney {
  return {
    state: int(registrationTotalCents) > 0 ? "unpaid" : "free",
    paid_cents: 0,
    refunded_cents: 0,
    triboo_fee_cents: 0,
    processor_fee_cents: 0,
    net_cents: 0,
  };
}

/** Money for a whole payment, before splitting between the runners it paid for. */
export function paymentMoney(p: RegistrationMoneyPaymentRow): RegistrationMoney {
  const amount = int(p.amount_cents);
  const legacy = p.triboo_fee_cents == null && p.processor_fee_cents == null;
  const triboo = legacy ? Math.max(0, amount - int(p.registration_amount_cents)) : int(p.triboo_fee_cents);
  const processor = legacy ? 0 : int(p.processor_fee_cents);

  if (p.status === "succeeded" || p.status === "partially_refunded") {
    const refunded = p.status === "partially_refunded" ? Math.min(amount, int(p.refunded_cents)) : 0;
    return {
      state: refunded > 0 ? "partially_refunded" : "paid",
      paid_cents: amount,
      refunded_cents: refunded,
      triboo_fee_cents: triboo,
      processor_fee_cents: processor,
      net_cents: amount - refunded - triboo - processor,
    };
  }
  if (p.status === "refunded") {
    return {
      state: "refunded",
      paid_cents: amount,
      refunded_cents: amount,
      triboo_fee_cents: 0,
      processor_fee_cents: processor,
      net_cents: -processor,
    };
  }
  return noPaymentMoney(amount);
}

/**
 * Split integer cents by weight so the parts add up exactly (largest remainder).
 * Zero / missing weights fall back to an even split.
 */
export function splitCents(total: number, weights: number[]): number[] {
  if (weights.length === 0) return [];
  const w = weights.map((x) => Math.max(0, int(x)));
  const sum = w.reduce((a, b) => a + b, 0);
  const shares = sum > 0 ? w.map((x) => x / sum) : w.map(() => 1 / w.length);
  const sign = total < 0 ? -1 : 1;
  const abs = Math.abs(int(total));
  const raw = shares.map((s) => s * abs);
  const parts = raw.map(Math.floor);
  let left = abs - parts.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => ({ i, frac: r - Math.floor(r) })).sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; left > 0; k = (k + 1) % order.length, left--) parts[order[k].i] += 1;
  return parts.map((x) => x * sign);
}

/** Split one payment's money between the registrations it paid for (weights = their totals). */
export function allocatePaymentMoney(money: RegistrationMoney, weights: number[]): RegistrationMoney[] {
  const paid = splitCents(money.paid_cents, weights);
  const refunded = splitCents(money.refunded_cents, weights);
  const triboo = splitCents(money.triboo_fee_cents, weights);
  const processor = splitCents(money.processor_fee_cents, weights);
  // Each part adds up exactly, so the derived nets add up exactly to the payment's net too.
  return weights.map((_, i) => ({
    state: money.state,
    paid_cents: paid[i],
    refunded_cents: refunded[i],
    triboo_fee_cents: triboo[i],
    processor_fee_cents: processor[i],
    net_cents: paid[i] - refunded[i] - triboo[i] - processor[i],
  }));
}

export function sumRegistrationMoney(items: Iterable<RegistrationMoney>): RegistrationMoneyTotals {
  const t = { ...EMPTY_REGISTRATION_MONEY_TOTALS };
  for (const m of items) {
    t.count += 1;
    for (const k of MONEY_KEYS) t[k] += m[k];
  }
  return t;
}

const mxn = (cents: number) => (cents / 100).toFixed(2);

/** CSV cells: paid, refunded, Triboo fee, processing fee, net (MXN, 2 decimals). */
export function registrationMoneyCsvCells(money: RegistrationMoney | undefined, fallbackTotalCents: number): string[] {
  const m = money ?? { ...noPaymentMoney(0), paid_cents: fallbackTotalCents, net_cents: fallbackTotalCents };
  return [m.paid_cents, m.refunded_cents, m.triboo_fee_cents, m.processor_fee_cents, m.net_cents].map(mxn);
}
