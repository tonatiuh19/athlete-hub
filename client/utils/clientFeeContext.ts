import type { FeeContext, FeePlan, PaymentMethodKey, ProcessorKey } from "@shared/feePlans";

/**
 * Client mirror of the server fee context so previews match checkout exactly.
 * Returns null for legacy (percentage) events.
 */
/** Mirrors server ASYNC_HOLD_DAYS (OXXO / SPEI spot hold window). */
export const ASYNC_HOLD_DAYS_CLIENT = 3;

export function buildClientFeeContext(
  source:
    | {
        feePlan?: FeePlan | null;
        checkoutProcessor?: ProcessorKey;
        enabledPaymentMethods?: PaymentMethodKey[];
      }
    | null
    | undefined,
  opts: { method?: PaymentMethodKey | null; participants?: number } = {},
): FeeContext | null {
  if (!source?.feePlan) return null;
  const processor = source.checkoutProcessor ?? "stripe";
  const enabled = source.enabledPaymentMethods?.length ? source.enabledPaymentMethods : ["card"];
  let method: PaymentMethodKey =
    opts.method && enabled.includes(opts.method) ? opts.method : "card";
  if (processor === "mercadopago") {
    // Server prices MP checkouts at the highest enabled method rate.
    const ref = 50_000;
    let best = -1;
    for (const m of enabled as PaymentMethodKey[]) {
      const r = source.feePlan.processorRates.mercadopago[m];
      const cost = ref * (r.percent / 100) + r.fixedCents;
      if (cost > best) {
        best = cost;
        method = m;
      }
    }
  }
  return {
    plan: source.feePlan,
    processor,
    method,
    participants: Math.max(1, opts.participants ?? 1),
  };
}

/**
 * Context for pricing an add-on on top of an existing ticket: fixed fees (Triboo MX$10,
 * processor fixed) are already charged once on the ticket, so only percentages apply.
 */
export function marginalFeeContext(ctx: FeeContext | null): FeeContext | null {
  if (!ctx) return null;
  const rates = ctx.plan.processorRates;
  const zeroFixed = (r: (typeof rates)["stripe"]) =>
    Object.fromEntries(
      Object.entries(r).map(([k, v]) => [k, { ...v, fixedCents: 0 }]),
    ) as (typeof rates)["stripe"];
  return {
    ...ctx,
    plan: {
      ...ctx.plan,
      tribooFixedCents: 0,
      processorRates: { stripe: zeroFixed(rates.stripe), mercadopago: zeroFixed(rates.mercadopago) },
    },
  };
}
