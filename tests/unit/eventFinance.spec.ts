import { describe, expect, it } from "vitest";
import { buildEventFinanceSummary } from "../../shared/eventFinance";

describe("buildEventFinanceSummary", () => {
  it("reconciles with the Stripe dashboard (Raíces del Sol snapshot, to the cent)", () => {
    const f = buildEventFinanceSummary(
      {
        collected_cents: 8_847_836,
        collected_count: 133,
        refunded_cents: 144_810,
        refunded_count: 3,
        triboo_fee_cents: 489_492,
        // 416,344 on kept charges + 7,092 on refunded ones (Stripe keeps those)
        processor_fee_cents: 423_436,
      },
      [
        { method: "card", count: 131, amount_cents: 8_732_275 },
        { method: "oxxo", count: 2, amount_cents: 115_561 },
      ],
      [],
    );
    expect(f.gross_cents).toBe(8_992_646); // Stripe "Lifetime total volume" $89,926.46
    expect(f.net_cents).toBe(7_934_908); // Stripe "Total balance" $79,349.08
    expect(f.by_method.map((m) => m.method)).toEqual(["card", "oxxo"]);
    expect(f.unpaid_confirmed_count).toBe(0);
  });

  it("flags unpaid confirmed registrations and caps the id list", () => {
    const ids = Array.from({ length: 60 }, (_, i) => i + 1);
    const f = buildEventFinanceSummary(undefined, [], ids);
    expect(f.unpaid_confirmed_count).toBe(60);
    expect(f.unpaid_registration_ids).toHaveLength(50);
    expect(f.net_cents).toBe(0);
    expect(f.gross_cents).toBe(0);
  });

  it("handles DB strings / nulls and drops empty methods", () => {
    const f = buildEventFinanceSummary(
      { collected_cents: "1000" as unknown as number, triboo_fee_cents: null as unknown as number },
      [
        { method: "card", count: "2", amount_cents: "1000" },
        { method: "spei", count: 0, amount_cents: 0 },
        { method: null, count: 1, amount_cents: 5 },
      ],
      [],
    );
    expect(f.collected_cents).toBe(1000);
    expect(f.net_cents).toBe(1000);
    expect(f.by_method).toEqual([
      { method: "card", count: 2, amount_cents: 1000 },
      { method: "other", count: 1, amount_cents: 5 },
    ]);
  });
});
