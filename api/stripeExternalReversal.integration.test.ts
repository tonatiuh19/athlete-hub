/**
 * Money that goes back in the Stripe dashboard (refund, lost dispute) must be mirrored in Triboo:
 * registration refunded and spot freed. Partial refunds and open disputes keep the runner.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import type { Express } from "express";
import { seeds, SCENARIO } from "../tests/helpers/scenarioDb";
import { mountRegistrationScenario, teardownHttpScenario } from "../tests/helpers/httpHarness";
import { createMockStripeClient, type MockStripeClient } from "../tests/helpers/mockStripeClient";

let stripe: MockStripeClient;
let app: Express;
let db: Awaited<ReturnType<typeof mountRegistrationScenario>>["db"];

const send = (event: Record<string, unknown>) =>
  request(app)
    .post("/api/webhooks/stripe")
    .set("stripe-signature", "sig_test")
    .set("Content-Type", "application/json")
    .send(JSON.stringify(event));

const pay = () => db.payments.find((p) => p.stripe_payment_intent_id === "pi_ext")!;
const reg = () => db.registrations.find((r) => r.athlete_id === SCENARIO.athleteId)!;
const sold = () => db.registrations.filter((r) => r.event_category_id === SCENARIO.categoryId && r.status === "confirmed").length;
const refunded = () => db.paymentRefunds.filter((r) => r.payment_id === pay().id).reduce((sum, r) => sum + r.amount_cents, 0);

beforeEach(async () => {
  stripe = createMockStripeClient();
  const mounted = await mountRegistrationScenario(seeds.paidConnectReady(), { stripe, auth: true });
  app = mounted.app;
  db = mounted.db;
  const checkout = await request(app)
    .post(`/api/events/${SCENARIO.slug}/register/checkout`)
    .set("Authorization", mounted.authHeader)
    .send({ categoryId: SCENARIO.categoryId, fieldValues: {}, idempotencyKey: "idem-ext" });
  expect(checkout.status).toBe(200);
  db.payments.find((p) => p.public_uuid === checkout.body.paymentPublicUuid)!.stripe_payment_intent_id = "pi_ext";
  vi.mocked(stripe.webhooks.constructEvent).mockImplementation((body) =>
    JSON.parse(typeof body === "string" ? body : body.toString()),
  );
  const ok = await send({
    id: "evt_paid",
    type: "payment_intent.succeeded",
    data: { object: { id: "pi_ext", status: "succeeded", amount: pay().amount_cents, latest_charge: "ch_ext", metadata: { payment_public_uuid: pay().public_uuid } } },
  });
  expect(ok.status).toBe(200);
  expect(reg().status).toBe("confirmed");
});

afterEach(async () => {
  await teardownHttpScenario();
});

describe("Stripe dashboard refunds and disputes", () => {
  it("full refund in Stripe → payment and registration refunded, spot freed", async () => {
    const before = sold();
    const res = await send({
      id: "evt_refund_full",
      type: "charge.refunded",
      data: { object: { id: "ch_ext", payment_intent: "pi_ext", amount: pay().amount_cents, amount_refunded: pay().amount_cents, refunded: true, refunds: { data: [{ id: "re_1" }] } } },
    });
    expect(res.status).toBe(200);
    expect(pay().status).toBe("refunded");
    expect(reg().status).toBe("refunded");
    expect(sold()).toBe(before - 1);
  });

  it("the same refund arriving twice frees the spot only once", async () => {
    const before = sold();
    const evt = (id: string) => ({
      id,
      type: "charge.refunded",
      data: { object: { id: "ch_ext", payment_intent: "pi_ext", amount: pay().amount_cents, amount_refunded: pay().amount_cents, refunded: true, refunds: { data: [] } } },
    });
    await send(evt("evt_r1"));
    await send(evt("evt_r2"));
    expect(sold()).toBe(before - 1);
  });

  it("partial refund → partially_refunded, runner keeps the spot", async () => {
    const res = await send({
      id: "evt_refund_partial",
      type: "charge.refunded",
      data: { object: { id: "ch_ext", payment_intent: "pi_ext", amount: pay().amount_cents, amount_refunded: 1000, refunded: false, refunds: { data: [] } } },
    });
    expect(res.status).toBe(200);
    expect(pay().status).toBe("partially_refunded");
    expect(reg().status).toBe("confirmed");
    expect(refunded()).toBe(1000);
  });

  it("partial refunds record only the new amount; a repeat webhook never double counts", async () => {
    const evt = (id: string, amountRefunded: number) => ({
      id,
      type: "charge.refunded",
      data: { object: { id: "ch_ext", payment_intent: "pi_ext", amount: pay().amount_cents, amount_refunded: amountRefunded, refunded: false, refunds: { data: [] } } },
    });
    await send(evt("evt_p1", 1000));
    await send(evt("evt_p1_retry", 1000));
    expect(refunded()).toBe(1000);
    await send(evt("evt_p2", 2500));
    expect(refunded()).toBe(2500);
  });

  it("a full refund after a partial one only records the rest", async () => {
    const amount = pay().amount_cents;
    await send({
      id: "evt_part_then_full_1",
      type: "charge.refunded",
      data: { object: { id: "ch_ext", payment_intent: "pi_ext", amount, amount_refunded: 1000, refunded: false, refunds: { data: [] } } },
    });
    await send({
      id: "evt_part_then_full_2",
      type: "charge.refunded",
      data: { object: { id: "ch_ext", payment_intent: "pi_ext", amount, amount_refunded: amount, refunded: true, refunds: { data: [{ id: "re_2" }] } } },
    });
    expect(pay().status).toBe("refunded");
    expect(refunded()).toBe(amount);
  });

  it("dispute opened keeps the runner; lost dispute refunds and frees the spot", async () => {
    const before = sold();
    await send({ id: "evt_dp_open", type: "charge.dispute.created", data: { object: { id: "dp_1", charge: "ch_ext", payment_intent: "pi_ext", reason: "fraudulent", status: "needs_response" } } });
    expect(reg().status).toBe("confirmed");
    expect(pay().failure_code).toBe("disputed");
    await send({ id: "evt_dp_lost", type: "charge.dispute.closed", data: { object: { id: "dp_1", charge: "ch_ext", payment_intent: "pi_ext", reason: "fraudulent", status: "lost" } } });
    expect(reg().status).toBe("refunded");
    expect(sold()).toBe(before - 1);
  });

  it("won dispute clears the flag and keeps everything", async () => {
    await send({ id: "evt_dp_open2", type: "charge.dispute.created", data: { object: { id: "dp_2", charge: "ch_ext", payment_intent: "pi_ext", reason: "general", status: "needs_response" } } });
    await send({ id: "evt_dp_won", type: "charge.dispute.closed", data: { object: { id: "dp_2", charge: "ch_ext", payment_intent: "pi_ext", reason: "general", status: "won" } } });
    expect(pay().failure_code ?? null).toBeNull();
    expect(pay().status).toBe("succeeded");
    expect(reg().status).toBe("confirmed");
  });
});
