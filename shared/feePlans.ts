/**
 * Fee plans (v2 commission model).
 *
 * A fee plan is an immutable, versioned row in `fee_plans`. Events point to a plan via
 * `events.fee_plan_id`; NULL means the legacy IVA-included percentage model
 * (`service_fee_percent`, 11% Stripe / 13% Mercado Pago) and keeps working unchanged.
 *
 * v2 model (per checkout):
 *   Triboo fee      = round(L * tribooPercent) + tribooFixedCents * participants
 *   Triboo IVA      = round(Triboo fee * ivaRate)                    (independent of the fee)
 *   Processor fee   = (T * procPercent + procFixed) * (1 + ivaRate)  (Stripe / Mercado Pago + IVA)
 *
 * pass_through: athlete total T is grossed-up so the organizer receives exactly L:
 *   T = ceil( (L + tribooTotal + procFixed*(1+iva)) / (1 - procPercent*(1+iva)) )
 * absorb_all:  T = L; organizer receives L - tribooTotal - processorTotal.
 *
 * `platformCutCents` (= T - organizer share) is what Triboo keeps on Stripe destination charges:
 * Stripe bills its processing fee to the platform, so the cut reimburses it exactly.
 * On Mercado Pago the processor fee is deducted from the seller, so the marketplace fee is only
 * Triboo fee + IVA (`mpMarketplaceFeeCents`).
 */

export type PaymentMethodKey = "card" | "oxxo" | "spei";
export type ProcessorKey = "stripe" | "mercadopago";

export const PAYMENT_METHOD_KEYS: readonly PaymentMethodKey[] = ["card", "oxxo", "spei"];

export function isPaymentMethodKey(value: unknown): value is PaymentMethodKey {
  return value === "card" || value === "oxxo" || value === "spei";
}

/** Sanitize a JSON / array value from DB or request into a method list. Card is always on. */
export function normalizeEnabledPaymentMethods(value: unknown): PaymentMethodKey[] {
  let raw: unknown = value;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      raw = [];
    }
  }
  const list = Array.isArray(raw) ? raw.filter(isPaymentMethodKey) : [];
  const set = new Set<PaymentMethodKey>(["card", ...list]);
  return PAYMENT_METHOD_KEYS.filter((k) => set.has(k));
}

export interface ProcessorRate {
  /** Percent, e.g. 3.6 */
  percent: number;
  fixedCents: number;
}

export type ProcessorRates = Record<ProcessorKey, Record<PaymentMethodKey, ProcessorRate>>;

export interface FeePlan {
  id: number;
  code: string;
  version: number;
  name: string;
  tribooPercent: number;
  /** Charged once per participant (ticket). */
  tribooFixedCents: number;
  ivaRate: number;
  processorRates: ProcessorRates;
}

export const V2_IVA_RATE = 0.16;

/** Stripe OXXO limits (MXN cents): vouchers must be between MX$10 and MX$10,000. */
export const OXXO_MIN_CENTS = 1_000;
export const OXXO_MAX_CENTS = 1_000_000;

/** v2 events: paid tickets below this price make fees exceed the ticket (product rule: MX$50). */
export const V2_MIN_PAID_PRICE_CENTS = 5_000;

export function v2PaidPriceTooLow(priceCents: number): boolean {
  return priceCents > 0 && priceCents < V2_MIN_PAID_PRICE_CENTS;
}

/** Max processor percent accepted in a plan (keeps the gross-up denominator well above 0). */
export const MAX_PROCESSOR_PERCENT = 20;

export function methodAllowedForAmount(method: PaymentMethodKey, athleteTotalCents: number): boolean {
  if (method !== "oxxo") return true;
  return athleteTotalCents >= OXXO_MIN_CENTS && athleteTotalCents <= OXXO_MAX_CENTS;
}

/** Seed values for plan `v2_2026` (mirrors the migration). Processor rates exclude IVA. */
export const V2_2026_PROCESSOR_RATES: ProcessorRates = {
  stripe: {
    card: { percent: 3.6, fixedCents: 300 },
    oxxo: { percent: 4, fixedCents: 300 },
    spei: { percent: 0, fixedCents: 700 },
  },
  mercadopago: {
    card: { percent: 3.49, fixedCents: 400 },
    oxxo: { percent: 3.79, fixedCents: 400 },
    spei: { percent: 3.49, fixedCents: 400 },
  },
};

export const V2_2026_PLAN: FeePlan = {
  id: 0,
  code: "v2_2026",
  version: 1,
  name: "Triboo 2026",
  tribooPercent: 3.5,
  tribooFixedCents: 1000,
  ivaRate: V2_IVA_RATE,
  processorRates: V2_2026_PROCESSOR_RATES,
};

function num(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function parseRate(value: unknown, fallback: ProcessorRate): ProcessorRate {
  if (!value || typeof value !== "object") return fallback;
  const v = value as Record<string, unknown>;
  return {
    percent: Math.min(MAX_PROCESSOR_PERCENT, Math.max(0, num(v.percent, fallback.percent))),
    fixedCents: Math.max(0, Math.round(num(v.fixedCents, fallback.fixedCents))),
  };
}

export function parseProcessorRates(value: unknown): ProcessorRates {
  let raw: unknown = value;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      raw = null;
    }
  }
  const obj = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out = {} as ProcessorRates;
  for (const proc of ["stripe", "mercadopago"] as ProcessorKey[]) {
    const procObj = (obj[proc] && typeof obj[proc] === "object" ? obj[proc] : {}) as Record<
      string,
      unknown
    >;
    out[proc] = {} as Record<PaymentMethodKey, ProcessorRate>;
    for (const m of PAYMENT_METHOD_KEYS) {
      out[proc][m] = parseRate(procObj[m], V2_2026_PROCESSOR_RATES[proc][m]);
    }
  }
  return out;
}

/** Map a `fee_plans` DB row to a FeePlan. */
export function feePlanFromRow(row: Record<string, unknown>): FeePlan {
  return {
    id: Number(row.id),
    code: String(row.code),
    version: Number(row.version ?? 1),
    name: String(row.name ?? row.code),
    tribooPercent: Math.max(0, num(row.triboo_percent, 0)),
    tribooFixedCents: Math.max(0, Math.round(num(row.triboo_fixed_cents, 0))),
    ivaRate: Math.max(0, num(row.iva_rate, V2_IVA_RATE)),
    processorRates: parseProcessorRates(row.processor_rates_json),
  };
}

/** Everything needed to price a checkout under a v2 plan. */
export interface FeeContext {
  plan: FeePlan;
  processor: ProcessorKey;
  method: PaymentMethodKey;
  /** Participants (tickets) in this checkout — MX$10 applies per participant. */
  participants: number;
  /** Extra Stripe MSI percent (card only), e.g. 5 for 3 months. */
  msiExtraPercent?: number;
}

export interface V2FeeParts {
  tribooFeeCents: number;
  tribooFeeIvaCents: number;
  processorFeeCents: number;
  processorFeeIvaCents: number;
  athleteTotalCents: number;
  /** What Triboo keeps on a Stripe destination charge (T - organizer transfer). */
  platformCutCents: number;
  organizerReceivesCents: number;
}

export function processorRateFor(ctx: FeeContext): ProcessorRate {
  const base = ctx.plan.processorRates[ctx.processor][ctx.method];
  const msi = ctx.processor === "stripe" && ctx.method === "card" ? ctx.msiExtraPercent ?? 0 : 0;
  return { percent: base.percent + Math.max(0, msi), fixedCents: base.fixedCents };
}

/** Split an IVA-included processor amount into net + IVA parts. */
function splitIva(grossCents: number, ivaRate: number): { net: number; iva: number } {
  if (grossCents <= 0) return { net: 0, iva: 0 };
  const net = Math.round(grossCents / (1 + ivaRate));
  return { net, iva: grossCents - net };
}

export function calcTribooFee(
  listPriceCents: number,
  ctx: FeeContext,
): { feeCents: number; ivaCents: number } {
  const L = Math.max(0, Math.round(listPriceCents));
  if (L <= 0) return { feeCents: 0, ivaCents: 0 };
  const participants = Math.max(1, Math.round(ctx.participants || 1));
  const feeCents =
    Math.round(L * (ctx.plan.tribooPercent / 100)) + ctx.plan.tribooFixedCents * participants;
  const ivaCents = Math.round(feeCents * ctx.plan.ivaRate);
  return { feeCents, ivaCents };
}

/**
 * Core v2 computation for a (possibly discounted) list price.
 * `tribooOverrideCents` lets a fee-side discount reduce the Triboo part (IVA included).
 */
export function computeV2FeeParts(opts: {
  listPriceCents: number;
  feePresentation: "pass_through" | "absorb_all";
  ctx: FeeContext;
  /** Optional Triboo total (fee + IVA) after a fee-side discount. */
  tribooTotalOverrideCents?: number;
}): V2FeeParts {
  const L = Math.max(0, Math.round(opts.listPriceCents));
  const { ctx } = opts;
  if (L <= 0) {
    return {
      tribooFeeCents: 0,
      tribooFeeIvaCents: 0,
      processorFeeCents: 0,
      processorFeeIvaCents: 0,
      athleteTotalCents: 0,
      platformCutCents: 0,
      organizerReceivesCents: 0,
    };
  }
  const iva = ctx.plan.ivaRate;
  let { feeCents: tribooFee, ivaCents: tribooIva } = calcTribooFee(L, ctx);
  if (opts.tribooTotalOverrideCents != null) {
    const total = Math.max(0, Math.min(tribooFee + tribooIva, opts.tribooTotalOverrideCents));
    const parts = splitIva(total, iva);
    tribooFee = parts.net;
    tribooIva = parts.iva;
  }
  const tribooTotal = tribooFee + tribooIva;
  const rate = processorRateFor(ctx);
  const r = (rate.percent / 100) * (1 + iva);
  const f = rate.fixedCents * (1 + iva);

  if (opts.feePresentation === "absorb_all") {
    const processorGross = Math.round(L * r + f);
    const p = splitIva(processorGross, iva);
    return {
      tribooFeeCents: tribooFee,
      tribooFeeIvaCents: tribooIva,
      processorFeeCents: p.net,
      processorFeeIvaCents: p.iva,
      athleteTotalCents: L,
      platformCutCents: tribooTotal + processorGross,
      organizerReceivesCents: L - tribooTotal - processorGross,
    };
  }

  const T = Math.ceil((L + tribooTotal + f) / (1 - r));
  // Rounding residual stays inside the processor line so parts always sum to T.
  const processorGross = T - L - tribooTotal;
  const p = splitIva(processorGross, iva);
  return {
    tribooFeeCents: tribooFee,
    tribooFeeIvaCents: tribooIva,
    processorFeeCents: p.net,
    processorFeeIvaCents: p.iva,
    athleteTotalCents: T,
    platformCutCents: T - L,
    organizerReceivesCents: L,
  };
}

/** Marketplace / application fee to send to Mercado Pago (processor fee is charged to seller). */
export function mpMarketplaceFeeCents(parts: Pick<V2FeeParts, "tribooFeeCents" | "tribooFeeIvaCents">): number {
  return parts.tribooFeeCents + parts.tribooFeeIvaCents;
}

/** Map a Stripe PaymentMethod type to our method key. */
export function paymentMethodKeyFromStripeType(type: string | null | undefined): PaymentMethodKey {
  if (type === "oxxo") return "oxxo";
  if (type === "customer_balance") return "spei";
  return "card";
}

/** Map a Mercado Pago payment_type_id to our method key. */
export function paymentMethodKeyFromMpType(type: string | null | undefined): PaymentMethodKey {
  if (type === "ticket" || type === "atm") return "oxxo";
  if (type === "bank_transfer") return "spei";
  return "card";
}

/** Mercado Pago payment types to exclude for disabled methods. */
export function mpExcludedPaymentTypes(enabled: PaymentMethodKey[]): Array<{ id: string }> {
  const out: Array<{ id: string }> = [];
  if (!enabled.includes("oxxo")) out.push({ id: "ticket" }, { id: "atm" });
  if (!enabled.includes("spei")) out.push({ id: "bank_transfer" });
  return out;
}

/** Stripe payment_method_types for enabled methods. */
export function stripePaymentMethodTypes(enabled: PaymentMethodKey[]): string[] {
  const out = ["card"];
  if (enabled.includes("oxxo")) out.push("oxxo");
  if (enabled.includes("spei")) out.push("customer_balance");
  return out;
}

export interface FeeComparisonRow {
  processor: ProcessorKey;
  method: PaymentMethodKey;
  parts: V2FeeParts;
}

/** Calculator helper — every processor × method for a list price. */
export function compareAllMethods(opts: {
  plan: FeePlan;
  listPriceCents: number;
  participants: number;
  feePresentation: "pass_through" | "absorb_all";
}): FeeComparisonRow[] {
  const rows: FeeComparisonRow[] = [];
  for (const processor of ["stripe", "mercadopago"] as ProcessorKey[]) {
    for (const method of PAYMENT_METHOD_KEYS) {
      rows.push({
        processor,
        method,
        parts: computeV2FeeParts({
          listPriceCents: opts.listPriceCents,
          feePresentation: opts.feePresentation,
          ctx: { plan: opts.plan, processor, method, participants: opts.participants },
        }),
      });
    }
  }
  return rows;
}
