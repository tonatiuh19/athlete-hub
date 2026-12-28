/**
 * Event money overview ("Resumen → Dinero"), built from real payments so it reconciles with the
 * Stripe dashboard of the organizer's connected account:
 *   gross (Stripe "lifetime volume") = collected + refunded
 *   net  (Stripe "total balance")    = collected − Triboo fee − processing fees
 * Partially refunded charges split: the kept part is collected, the returned part refunded.
 * Processing fees count on refunded charges too: Stripe does not return them on a refund.
 */
export interface EventFinanceTotalsRow {
  /** Charges that went through and stayed (succeeded, plus the kept part of partial refunds). */
  collected_cents: number;
  collected_count: number;
  refunded_cents: number;
  refunded_count: number;
  /** Triboo fee + IVA on kept charges. */
  triboo_fee_cents: number;
  /** Card / OXXO / SPEI processing fees (+ IVA) on kept AND refunded charges. */
  processor_fee_cents: number;
}

export interface EventFinanceMethodRow {
  method: string;
  count: number;
  amount_cents: number;
}

export interface EventFinanceSummary {
  gross_cents: number;
  collected_cents: number;
  collected_count: number;
  refunded_cents: number;
  refunded_count: number;
  triboo_fee_cents: number;
  processor_fee_cents: number;
  net_cents: number;
  by_method: EventFinanceMethodRow[];
  /** Confirmed, priced registrations with no successful payment behind them. */
  unpaid_confirmed_count: number;
  unpaid_registration_ids: number[];
  /** Same registrations with who they are and why they have no payment (first 50). */
  unpaid_registrations: EventUnpaidRegistration[];
  /** OXXO vouchers issued and not paid yet (still inside their validity window). */
  oxxo_pending: EventOxxoPending;
  /** Money received whose registration could not be created (Triboo resolves these). */
  paid_unregistered: EventPaidUnregistered;
}

/**
 * Why a confirmed registration has no payment of its own:
 * - payment_reused: its group order was confirmed with a charge that already paid an earlier order
 * - payment_missing: no successful charge at all (failed, abandoned or never created)
 */
export type EventUnpaidReason = "payment_reused" | "payment_missing";

export interface EventUnpaidRegistration {
  id: number;
  name: string;
  reason: EventUnpaidReason;
}

export interface EventPaidUnregistered {
  count: number;
  amount_cents: number;
  /** Who paid (first 50). */
  names: string[];
}

export interface EventOxxoPending {
  count: number;
  amount_cents: number;
  /** ISO time the earliest open voucher expires, or null when there are none. */
  next_expires_at: string | null;
}

/** OXXO vouchers are created with `expires_after_days: 3` (see the Stripe checkout in api/index.ts). */
export const OXXO_VOUCHER_DAYS = 3;

const EMPTY_OXXO: EventOxxoPending = { count: 0, amount_cents: 0, next_expires_at: null };

export function unpaidReasonCounts(rows: EventUnpaidRegistration[]): Record<EventUnpaidReason, number> {
  const out: Record<EventUnpaidReason, number> = { payment_reused: 0, payment_missing: 0 };
  for (const r of rows) out[r.reason] += 1;
  return out;
}

const n = (v: unknown) => {
  const x = Number(v ?? 0);
  return Number.isFinite(x) ? Math.round(x) : 0;
};

export function buildEventFinanceSummary(
  totals: Partial<EventFinanceTotalsRow> | undefined,
  methods: Array<{ method?: unknown; count?: unknown; amount_cents?: unknown }>,
  unpaid: Array<number | EventUnpaidRegistration>,
  oxxoPending?: Partial<EventOxxoPending> | null,
  paidUnregistered: Array<{ name: string; amount_cents: number }> = [],
): EventFinanceSummary {
  const unpaidRows: EventUnpaidRegistration[] = unpaid.map((u) =>
    typeof u === "number" ? { id: u, name: "", reason: "payment_missing" } : u,
  );
  const collected = n(totals?.collected_cents);
  const refunded = n(totals?.refunded_cents);
  const triboo = n(totals?.triboo_fee_cents);
  const processor = n(totals?.processor_fee_cents);
  return {
    gross_cents: collected + refunded,
    collected_cents: collected,
    collected_count: n(totals?.collected_count),
    refunded_cents: refunded,
    refunded_count: n(totals?.refunded_count),
    triboo_fee_cents: triboo,
    processor_fee_cents: processor,
    net_cents: collected - triboo - processor,
    by_method: methods
      .map((m) => ({
        method: String(m.method ?? "other") || "other",
        count: n(m.count),
        amount_cents: n(m.amount_cents),
      }))
      .filter((m) => m.count > 0)
      .sort((a, b) => b.amount_cents - a.amount_cents),
    unpaid_confirmed_count: unpaidRows.length,
    unpaid_registration_ids: unpaidRows.slice(0, 50).map((u) => u.id),
    unpaid_registrations: unpaidRows.slice(0, 50),
    oxxo_pending: oxxoPending
      ? {
          count: n(oxxoPending.count),
          amount_cents: n(oxxoPending.amount_cents),
          next_expires_at: oxxoPending.next_expires_at ?? null,
        }
      : EMPTY_OXXO,
    paid_unregistered: {
      count: paidUnregistered.length,
      amount_cents: paidUnregistered.reduce((sum, p) => sum + n(p.amount_cents), 0),
      names: paidUnregistered.slice(0, 50).map((p) => p.name),
    },
  };
}
