/**
 * A checkout ID whose PaymentIntent already took the money, or has an OXXO voucher / 3DS
 * challenge out there, must never be re-pointed at a different cart (prod incident 2026-12-17:
 * a paid payment was re-pointed and confirmed a second, unpaid order).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import type Stripe from "stripe";
import { seeds } from "../tests/helpers/scenarioDb";
import { mountRegistrationScenario, teardownHttpScenario, SCENARIO } from "../tests/helpers/httpHarness";
import { createMockStripeClient } from "../tests/helpers/mockStripeClient";

async function singleReplayWithDiscount(pi: Partial<Stripe.PaymentIntent>) {
  const stripe = createMockStripeClient({});
  const ctx = await mountRegistrationScenario(seeds.paidWithDiscount(), { stripe });
  ctx.db.seedPendingStripeCheckout({
    publicUuid: "pay-in-flight",
    idempotencyKey: "idem-in-flight",
    amountCents: 105450,
    metadata: { categoryId: SCENARIO.categoryId, categoryName: "10K Elite", fieldValues: {} },
  });
  vi.mocked(stripe.paymentIntents.retrieve).mockImplementation(
    (async (id: string) =>
      ({ id, object: "payment_intent", amount: 105450, metadata: {}, client_secret: "cs_x", ...pi }) as Stripe.PaymentIntent) as never,
  );
  const res = await request(ctx.app)
    .post(`/api/events/${SCENARIO.slug}/register/checkout`)
    .set("Authorization", ctx.authHeader)
    .send({ categoryId: SCENARIO.categoryId, fieldValues: {}, idempotencyKey: "idem-in-flight", discountCode: "EARLY10" });
  const pay = ctx.db.payments.find((p) => p.public_uuid === "pay-in-flight")!;
  return { res, pay };
}

describe("single checkout: money in flight is never re-pointed", () => {
  afterEach(async () => {
    await teardownHttpScenario();
  });

  it("issued OXXO voucher + cart changed → 409, the voucher's payment keeps its amount", async () => {
    const { res, pay } = await singleReplayWithDiscount({
      status: "requires_action",
      next_action: { type: "oxxo_display_details" } as Stripe.PaymentIntent.NextAction,
    });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("checkout_already_paid");
    expect(pay.amount_cents).toBe(105450);
  });

  it("charge already succeeded (webhook pending) + cart changed → 409, untouched", async () => {
    const { res, pay } = await singleReplayWithDiscount({ status: "succeeded" });
    expect(res.status).toBe(409);
    expect(pay.amount_cents).toBe(105450);
  });

  it("PaymentIntent created but not paid → the discount is applied (not blocked)", async () => {
    const { res, pay } = await singleReplayWithDiscount({ status: "requires_payment_method" });
    expect(res.status).not.toBe(409);
    expect(pay.amount_cents).not.toBe(105450);
  });
});
