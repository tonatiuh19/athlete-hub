/**
 * Paid group checkout, same checkout ID, participants edited after the PaymentIntent exists.
 * - PI already charged (webhook not processed yet): the row must NOT be re-pointed (409).
 * - PI still awaiting payment: the edit is applied (new people stored for that payment).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import type Stripe from "stripe";
import { seeds } from "../tests/helpers/scenarioDb";
import { mountRegistrationScenario, teardownHttpScenario, SCENARIO } from "../tests/helpers/httpHarness";
import { createMockStripeClient } from "../tests/helpers/mockStripeClient";

const guest = (first: string, email: string) => ({
  lineId: "guest-1",
  participantType: "guest" as const,
  categoryId: SCENARIO.categoryId,
  fieldValues: {},
  guest: { firstName: first, lastName: "Race", email, dateOfBirth: "1992-06-01", gender: "female" },
});

async function startPaidGroup(piStatus: Stripe.PaymentIntent.Status, rowStatus?: string) {
  const stripe = createMockStripeClient({});
  const seed = seeds.paidConnectReady();
  seed.event = { ...seed.event, allow_group_registration: 1, max_registrations_per_order: 10 } as typeof seed.event;
  const ctx = await mountRegistrationScenario(seed, { stripe });
  const key = `grp-race-${piStatus}`;
  const first = await request(ctx.app)
    .post(`/api/events/${SCENARIO.slug}/register/checkout`)
    .set("Authorization", ctx.authHeader)
    .send({ idempotencyKey: key, lineItems: [guest("Original", "original@test.local")] });
  if (rowStatus) {
    const row = ctx.db.payments.find((p) => p.public_uuid === first.body.paymentPublicUuid);
    if (row) row.status = rowStatus as typeof row.status;
  }
  vi.mocked(stripe.paymentIntents.retrieve).mockImplementation(
    (async (id: string) =>
      ({ id, object: "payment_intent", status: piStatus, client_secret: "cs_x", amount: first.body.amountCents, metadata: {} }) as unknown as Stripe.PaymentIntent) as never,
  );
  const edited = await request(ctx.app)
    .post(`/api/events/${SCENARIO.slug}/register/checkout`)
    .set("Authorization", ctx.authHeader)
    .send({ idempotencyKey: key, lineItems: [guest("Editada", "editada@test.local")] });
  return { ...ctx, first, edited };
}

describe("paid group: editing participants with the same checkout ID", () => {
  afterEach(async () => {
    await teardownHttpScenario();
  });

  it("PI already charged → 409, the paid row keeps the original people and PaymentIntent", async () => {
    const { first, edited, db } = await startPaidGroup("succeeded");
    if (first.status !== 200) console.log("FIRST", first.status, JSON.stringify(first.body));
    expect(first.status).toBe(200);
    const pay = db.payments.find((p) => p.public_uuid === first.body.paymentPublicUuid)!;
    expect(edited.status).toBe(409);
    expect(edited.body.code).toBe("checkout_already_paid");
    expect(JSON.stringify(pay.metadata_json)).toContain("original@test.local");
    expect(JSON.stringify(pay.metadata_json)).not.toContain("editada@test.local");
    expect(pay.stripe_payment_intent_id).toBeTruthy();
  });

  it("PI still awaiting payment → the edit is applied to that payment", async () => {
    const { first, edited, db } = await startPaidGroup("requires_payment_method");
    expect(first.status).toBe(200);
    if (edited.status !== 200) console.log("EDITED", edited.status, JSON.stringify(edited.body));
    expect(edited.status).toBe(200);
    const pay = db.payments.find((p) => p.public_uuid === edited.body.paymentPublicUuid)!;
    expect(JSON.stringify(pay.metadata_json)).toContain("editada@test.local");
  });

  it("issued voucher / 3DS still open (requires_action) with other people → 409, never re-pointed", async () => {
    const { first, edited, db } = await startPaidGroup("requires_action");
    expect(first.status).toBe(200);
    expect(edited.status).toBe(409);
    const pay = db.payments.find((p) => p.public_uuid === first.body.paymentPublicUuid)!;
    expect(JSON.stringify(pay.metadata_json)).toContain("original@test.local");
  });

  it("row already 'processing' (voucher / transfer in flight) with other people → 409, untouched", async () => {
    const { first, edited, db } = await startPaidGroup("requires_action", "processing");
    expect(first.status).toBe(200);
    expect(edited.status).toBe(409);
    expect(edited.body.code).toBe("checkout_already_paid");
    const pay = db.payments.find((p) => p.public_uuid === first.body.paymentPublicUuid)!;
    expect(JSON.stringify(pay.metadata_json)).toContain("original@test.local");
  });
});
