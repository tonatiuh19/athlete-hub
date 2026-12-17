/**
 * Event money overview ("Resumen → Dinero"), built from real payments so it reconciles with the
 * Stripe dashboard of the organizer's connected account:
 *   gross (Stripe "lifetime volume") = collected + refunded
 *   net  (Stripe "total balance")    = collected − Triboo fee − processing fees
 * Processing fees count on refunded charges too: Stripe does not return them on a refund.
 */
export interface EventFinanceTotalsRow {
  /** Charges that went through and stayed (status succeeded). */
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
}

const n = (v: unknown) => {
  const x = Number(v ?? 0);
  return Number.isFinite(x) ? Math.round(x) : 0;
};

export function buildEventFinanceSummary(
  totals: Partial<EventFinanceTotalsRow> | undefined,
  methods: Array<{ method?: unknown; count?: unknown; amount_cents?: unknown }>,
  unpaidRegistrationIds: number[],
): EventFinanceSummary {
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
    unpaid_confirmed_count: unpaidRegistrationIds.length,
    unpaid_registration_ids: unpaidRegistrationIds.slice(0, 50),
  };
}
