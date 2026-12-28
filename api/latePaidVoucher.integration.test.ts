/**
 * Prod incident Dec 2026 (Raíces del Sol): OXXO vouchers issued during "Preventa" were paid after
 * it closed. The money was kept, the registration refused, and a later checkout hid the evidence.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import type Stripe from "stripe";
import { getCapturedTestEmails, resetCapturedTestEmails } from "./testHooks";
import { seeds } from "../tests/helpers/scenarioDb";
import { mountRegistrationScenario, teardownHttpScenario, SCENARIO } from "../tests/helpers/httpHarness";
import { createMockStripeClient } from "../tests/helpers/mockStripeClient";
import { reconcilePaidPayments } from "../server/paymentReconciliation";

const HOUR = 3_600_000;
const ago = (h: number) => new Date(Date.now() - h * HOUR).toISOString();

async function mount(opts: { method?: string; startedHoursAgo?: number; closedHoursAgo?: number | null } = {}) {
  process.env.STRIPE_WEBHOOK_SECRET ||= "whsec_test";
  const stripe = createMockStripeClient();
  vi.mocked(stripe.webhooks.constructEvent).mockImplementation(((body: Buffer | string) =>
    JSON.parse(String(body))) as never);
  const ctx = await mountRegistrationScenario(seeds.paidConnectReady(), { stripe, auth: true });
  if (opts.closedHoursAgo !== null) ctx.db.category.registration_closes_at = ago(opts.closedHoursAgo ?? 48) as never;
  ctx.db.seedPendingStripeCheckout({ publicUuid: "pay-voucher", idempotencyKey: "idem-voucher", amountCents: 48505 });
  const pay = ctx.db.payments.find((p) => p.public_uuid === "pay-voucher")!;
  Object.assign(pay, { payment_method_type: opts.method ?? "oxxo", created_at: ago(opts.startedHoursAgo ?? 60) });
  const pi = (status: string) =>
    ({
      id: "pi_mock_processing", object: "payment_intent", status, amount: 48505, client_secret: "cs_x",
      latest_charge: "py_1", metadata: { payment_public_uuid: "pay-voucher" },
    }) as unknown as Stripe.PaymentIntent;
  const webhook = (id = "evt_paid") =>
    request(ctx.app).post("/api/webhooks/stripe").set("stripe-signature", "s").set("Content-Type", "application/json")
      .send(JSON.stringify({ id, type: "payment_intent.succeeded", data: { object: pi("succeeded") } }));
  const newCheckout = () =>
    request(ctx.app).post(`/api/events/${SCENARIO.slug}/register/checkout`).set("Authorization", ctx.authHeader)
      .send({ categoryId: SCENARIO.categoryId, fieldValues: {}, idempotencyKey: "idem-new" });
  return { ...ctx, stripe, pay: pay as typeof pay & { failure_code?: string }, pi, webhook, newCheckout };
}

afterEach(async () => {
  resetCapturedTestEmails();
  await teardownHttpScenario();
});

describe("voucher paid after its stage closed", () => {
  it("registers the runner when checkout started while sales were open", async () => {
    const c = await mount();
    expect((await c.webhook()).status).toBe(200);
    expect(c.pay.status).toBe("succeeded");
    expect(c.db.registrations).toHaveLength(1);
  });

  it("a refused payment is flagged and Triboo is emailed once", async () => {
    const c = await mount({ startedHoursAgo: 24 });
    await c.webhook("evt_1");
    await c.webhook("evt_2");
    expect(c.db.registrations).toHaveLength(0);
    // Rollback restores cloned rows in the fake database: read the current one.
    expect(c.db.payments.find((p) => p.public_uuid === "pay-voucher")).toMatchObject({ failure_code: "needs_manual_refund" });
    const alerts = getCapturedTestEmails().filter((e) => e.subject.includes("sin inscripción"));
    expect(alerts).toHaveLength(1);
    expect(alerts[0].to).toBe("ayuda@triboosport.com");
  });

  it("a new checkout never hides a flagged payment nor charges again", async () => {
    const c = await mount({ closedHoursAgo: null });
    c.pay.failure_code = "needs_manual_refund";
    const res = await c.newCheckout();
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("payment_under_review");
    expect(c.pay).toMatchObject({ status: "processing", failure_code: "needs_manual_refund" });
    expect(c.stripe.createdPaymentIntents).toHaveLength(0);
  });

  it("a new checkout registers an earlier payment whose webhook was lost", async () => {
    const c = await mount({ closedHoursAgo: null });
    vi.mocked(c.stripe.paymentIntents.retrieve).mockResolvedValue(c.pi("succeeded") as never);
    const res = await c.newCheckout();
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("already_registered");
    expect(c.pay.status).toBe("succeeded");
    expect(c.db.registrations).toHaveLength(1);
  });

  it("an expired voucher Stripe can still collect stays marked as open", async () => {
    const c = await mount({ closedHoursAgo: null });
    vi.mocked(c.stripe.paymentIntents.retrieve).mockResolvedValue(c.pi("processing") as never);
    vi.mocked(c.stripe.paymentIntents.cancel).mockRejectedValue(new Error("cannot cancel"));
    await c.newCheckout();
    expect(c.pay.failure_code).toBe("superseded_voucher_open");
  });
});

describe("resuming a checkout after the stage closed", () => {
  const resume = (c: Awaited<ReturnType<typeof mount>>) =>
    request(c.app).post(`/api/events/${SCENARIO.slug}/register/resume`).set("Authorization", c.authHeader)
      .send({ paymentPublicUuid: "pay-voucher" });

  it("is refused when nothing was paid or issued", async () => {
    const c = await mount();
    vi.mocked(c.stripe.paymentIntents.retrieve).mockResolvedValue(c.pi("requires_payment_method") as never);
    expect((await resume(c)).status).toBe(410);
    expect(c.stripe.createdPaymentIntents).toHaveLength(0);
  });
  it("still shows a voucher that was already issued", async () => {
    const c = await mount();
    vi.mocked(c.stripe.paymentIntents.retrieve).mockResolvedValue(c.pi("requires_action") as never);
    expect((await resume(c)).status).toBe(200);
  });
});

describe("hourly reconciliation", () => {
  const setup = (charge: Partial<Stripe.Charge>, rows: unknown[]) => {
    const finalize = vi.fn(async () => ({ success: true }));
    const query = vi.fn(async () => [rows, []]);
    const event = (uuid?: string) => ({ data: { object: { id: `pi_${uuid}`, metadata: uuid ? { payment_public_uuid: uuid } : {} } } });
    const stripe = {
      events: { list: vi.fn(() => (async function* () { yield event("a"); yield event("b"); yield event(undefined); })()) },
      paymentIntents: { retrieve: vi.fn(async (id: string) => ({ id, status: "succeeded", latest_charge: { id: "py", amount_refunded: 0, ...charge } })) },
    };
    return { finalize, query, run: () => reconcilePaidPayments({ pool: { query } as never, stripe: stripe as never, finalize }) };
  };

  it("finalizes only what the database lacks, ignoring charges from other businesses", async () => {
    const s = setup({}, [{ public_uuid: "b" }]);
    expect(await s.run()).toEqual({ checked: 2, recovered: 1, failed: 0 });
    expect(s.finalize).toHaveBeenCalledExactlyOnceWith("b", expect.objectContaining({ id: "pi_b", latest_charge: "py" }));
  });
  it("skips refunded charges", async () => {
    const s = setup({ amount_refunded: 100 }, [{ public_uuid: "a" }]);
    expect((await s.run()).recovered).toBe(0);
    expect(s.finalize).not.toHaveBeenCalled();
  });
  it("endpoint needs the cron secret", async () => {
    const c = await mount();
    expect((await request(c.app).get("/api/cron/reconcile-payments")).status).toBe(401);
  });
});
