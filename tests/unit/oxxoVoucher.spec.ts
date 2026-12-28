import { describe, expect, it, vi } from "vitest";
import { formatOxxoReference, oxxoBarcodeWidths } from "@shared/oxxoVoucher";
import { loadOxxoVoucher } from "../../server/oxxoVoucher";

/** Reads symbol values back from widths, using only digit pairs' own barcodes as the key. */
const symbols = (w: number[]) => w.slice(0, -7).join("").match(/.{6}/g)!;

describe("OXXO barcode (Code 128 C)", () => {
  // Codes decoded from vouchers Stripe itself rendered: live (16 digits) and test (32 digits).
  it.each([
    ["9101552317122116", [91, 1, 55, 23, 17, 12, 21, 16, 63], 123],
    [
      "12345678901234657890123456789012",
      [12, 34, 56, 78, 90, 12, 34, 65, 78, 90, 12, 34, 56, 78, 90, 12, 33],
      211,
    ],
  ])("matches Stripe's bars for %s", (reference, codes, modules) => {
    const widths = oxxoBarcodeWidths(reference)!;
    const [start, ...rest] = symbols(widths);
    expect(start).toBe("211232");
    expect(widths.slice(-7).join("")).toBe("2331112");
    const symbolOf = (v: number) =>
      symbols(oxxoBarcodeWidths(String(v).padStart(2, "0"))!)[1];
    expect(rest).toEqual(codes.map(symbolOf));
    expect(widths.reduce((a, b) => a + b, 0)).toBe(modules);
  });

  it("every symbol is 11 modules and unique", () => {
    const all = Array.from(
      { length: 100 },
      (_, i) => symbols(oxxoBarcodeWidths(String(i).padStart(2, "0"))!)[1],
    );
    expect(new Set(all).size).toBe(100);
    for (const s of all)
      expect([...s].reduce((a, b) => a + Number(b), 0)).toBe(11);
  });

  it("refuses what it can't encode instead of drawing a wrong barcode", () => {
    for (const bad of ["", "123", "12a4", "12 34"])
      expect(oxxoBarcodeWidths(bad)).toBeNull();
  });

  it("groups the reference", () => {
    expect(formatOxxoReference("9101552317122116")).toBe("9101 5523 1712 2116");
  });
});

const UUID = "3f0c1f6e-8f0e-4a53-9a35-1c0f7f1f2a10";
const NOW = Date.parse("2026-12-28T12:00:00Z");
const LATER = NOW / 1000 + 3600;

function load(
  pay: Record<string, unknown> | null,
  pi: Record<string, unknown> = {},
  id = UUID,
) {
  const query = vi.fn(async () => [
    pay
      ? [
          {
            status: "processing",
            failure_code: null,
            amount_cents: 100,
            is_simulation: 0,
            stripe_payment_intent_id: "pi_1",
            concept: "6K",
            method: "oxxo",
            title: "Carrera",
            slug: "carrera",
            support_email: null,
            ...pay,
          },
        ]
      : [],
  ]);
  const retrieve = vi.fn(async () => ({
    status: "requires_action",
    amount: 48505,
    next_action: {
      oxxo_display_details: {
        number: "9101552317122116",
        expires_after: LATER,
        hosted_voucher_url: "https://v",
      },
    },
    ...pi,
  }));
  const run = loadOxxoVoucher({
    pool: { query } as never,
    stripeFor: () => ({ paymentIntents: { retrieve } }) as never,
    paymentPublicUuid: id,
    nowMs: NOW,
  });
  return { run, query, retrieve };
}

describe("loadOxxoVoucher", () => {
  it("open voucher: event, charge amount, reference and Triboo support by default", async () => {
    expect(await load({}).run).toEqual({
      status: "open",
      eventTitle: "Carrera",
      eventSlug: "carrera",
      concept: "6K",
      supportEmail: "ayuda@triboosport.com",
      amountCents: 48505,
      reference: "9101552317122116",
      expiresAt: new Date(LATER * 1000).toISOString(),
      hostedUrl: "https://v",
    });
  });

  it("group order: counts per distance", async () => {
    const line_items = JSON.stringify(
      ["6K", "12K", "6K"].map((categoryName) => ({ categoryName })),
    );
    expect(
      (await load({ concept: "6K, 12K, 6K", line_items }).run)?.concept,
    ).toBe("2 × 6K, 1 × 12K");
  });

  it("uses the event's own support email", async () => {
    expect(
      (await load({ support_email: "carrera@test.local" }).run)?.supportEmail,
    ).toBe("carrera@test.local");
  });

  it.each([
    ["paid in our records", { status: "succeeded" }, {}, "paid"],
    [
      "paid, awaiting review",
      { failure_code: "needs_manual_refund" },
      {},
      "paid",
    ],
    ["paid at Stripe, webhook late", {}, { status: "succeeded" }, "paid"],
    [
      "superseded but paid at Stripe",
      { status: "failed", failure_code: "superseded_voucher_open" },
      { status: "succeeded" },
      "paid",
    ],
    [
      "superseded",
      { status: "failed", failure_code: "superseded_voucher_open" },
      {},
      "replaced",
    ],
    [
      "past its date",
      {},
      {
        next_action: {
          oxxo_display_details: {
            number: "1234",
            expires_after: NOW / 1000 - 1,
          },
        },
      },
      "expired",
    ],
    [
      "waiting on OXXO after its date",
      {},
      { status: "processing", next_action: null },
      "expired",
    ],
  ])("%s → no reference", async (_n, pay, pi, status) => {
    expect(await load(pay, pi).run).toMatchObject({
      status,
      reference: null,
      hostedUrl: null,
    });
  });

  it("not found: unknown, other methods, malformed ids (never reach the database)", async () => {
    expect(await load(null).run).toBeNull();
    expect(await load({ method: "card" }).run).toBeNull();
    const bad = load({}, {}, "1 OR 1=1");
    expect(await bad.run).toBeNull();
    expect(bad.query).not.toHaveBeenCalled();
  });
});

describe("voucher link in production", () => {
  it("is served as an app page, not as the SEO server's 404", async () => {
    const { routes } = (await import("../../vercel.json")).default;
    const hit = routes.find((r) => r.src && new RegExp(`^${r.src}$`).test(`/voucher/${UUID}`));
    expect(hit?.dest).toBe("/index.html");
  });
});
