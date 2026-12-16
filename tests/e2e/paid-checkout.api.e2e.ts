/**
 * Paid checkout at the API level (Stripe TEST mode, real PaymentIntents + webhooks):
 * idempotent checkout / confirm (no double charge), already-registered refusal, SPEI not offered,
 * OXXO spot hold (issued → held for the voucher's life, no registration), group order with paid
 * lines. (Hold release on paid / expired vouchers is covered in paid-checkout.ui.e2e.ts.)
 */
import { expect, test, type APIRequestContext } from "@playwright/test";
import { closeDb, queryRows } from "./support/db";
import {
  OXXO_EMAIL,
  expectConnectWiring,
  payIntent,
  paymentsFor,
  registrationsFor,
  stripe,
  waitWebhookProcessed,
} from "./support/paid";
import { loadState } from "./support/state";

const state = loadState();
const paid = state.paid!;

test.skip(!paid, "paid fixture disabled (E2E_SKIP_PAID=1)");
test.beforeEach(({}, info) => {
  test.skip(info.project.name !== "desktop", "API checks run once");
});
test.afterAll(async () => {
  await closeDb();
});

const url = (p: string) => `/api/events/${paid.eventSlug}/register/${p}`;
const bearer = (key: keyof typeof paid.athletes) => ({ Authorization: `Bearer ${paid.athletes[key].token}` });
const piIdOf = (clientSecret: string) => clientSecret.split("_secret_")[0];
const regular10k = () => paid.categoryIds["10K · Regular"];

async function checkout(request: APIRequestContext, who: keyof typeof paid.athletes, data: Record<string, unknown>) {
  return request.post(url("checkout"), {
    headers: bearer(who),
    data: { fieldValues: { talla_playera: "M" }, ...data },
  });
}

test("double checkout + double confirm with one idempotency key: one payment, one charge, one registration", async ({ request }) => {
  const key = `${state.runId}-idem`;
  const body = { categoryId: regular10k(), idempotencyKey: key, paymentMethod: "card" };
  const [a, b] = await Promise.all([checkout(request, "idem", body), checkout(request, "idem", body)]);
  expect(a.status(), await a.text()).toBe(200);
  expect(b.status(), await b.text()).toBe(200);
  const ja = await a.json();
  const jb = await b.json();
  expect(jb.paymentPublicUuid).toBe(ja.paymentPublicUuid);
  expect(piIdOf(jb.clientSecret)).toBe(piIdOf(ja.clientSecret));

  const athlete = paid.athletes.idem;
  let pays = await paymentsFor(athlete.id, paid.eventId);
  expect(pays).toHaveLength(1);
  const piId = piIdOf(ja.clientSecret);
  await payIntent(piId);

  const confirm = () => request.post(url("confirm"), { headers: bearer("idem"), data: { paymentPublicUuid: ja.paymentPublicUuid } });
  const [c1, c2] = await Promise.all([confirm(), confirm()]);
  expect(c1.status(), await c1.text()).toBe(200);
  expect(c2.status(), await c2.text()).toBe(200);
  expect((await c1.json()).registration.public_uuid).toBe((await c2.json()).registration.public_uuid);

  await waitWebhookProcessed(piId, "payment_intent.succeeded");
  const regs = await registrationsFor(athlete.id, paid.eventId);
  expect(regs).toHaveLength(1);
  pays = await paymentsFor(athlete.id, paid.eventId);
  expect(pays.map((p) => p.status)).toEqual(["succeeded"]);
  const charges = await stripe().charges.list({ payment_intent: piId });
  expect(charges.data).toHaveLength(1);
  const pi = await stripe().paymentIntents.retrieve(piId);
  expect(pi.amount).toBe(ja.amountCents);
  expectConnectWiring(pi, paid, pays[0].service_fee_cents);

  // Same key replayed after success: no new intent / charge.
  const replay = await checkout(request, "idem", body);
  expect([200, 409]).toContain(replay.status());
  expect(await stripe().charges.list({ payment_intent: piId }).then((r) => r.data.length)).toBe(1);

  // Fresh key: already registered.
  const again = await checkout(request, "idem", { ...body, idempotencyKey: `${key}-2` });
  expect(again.status()).toBe(409);
  expect((await again.json()).code).toBe("already_registered");
  expect(await paymentsFor(athlete.id, paid.eventId).then((r) => r.filter((p) => p.status === "succeeded").length)).toBe(1);
});

test("SPEI is not enabled: a SPEI request is priced and charged as card, switching to SPEI is refused", async ({ request }) => {
  const res = await checkout(request, "apiCard", {
    categoryId: regular10k(),
    idempotencyKey: `${state.runId}-spei`,
    paymentMethod: "spei",
  });
  expect(res.status(), await res.text()).toBe(200);
  const body = await res.json();
  expect(body.enabledPaymentMethods).toEqual(["card", "oxxo"]);
  expect(body.paymentMethod).toBe("card");
  const pi = await stripe().paymentIntents.retrieve(piIdOf(body.clientSecret));
  expect(pi.payment_method_types).toEqual(["card"]);

  const sw = await request.post(url("checkout/payment-method"), {
    headers: bearer("apiCard"),
    data: { paymentPublicUuid: body.paymentPublicUuid, paymentMethod: "spei" },
  });
  expect(sw.status()).toBe(400);
  expect((await sw.json()).code).toBe("payment_method_disabled");

  // Public event detail advertises card + oxxo only.
  const ev = await (await request.get(`/api/events/${paid.eventSlug}`)).json();
  expect(ev.enabledPaymentMethods).toEqual(["card", "oxxo"]);
  expect(ev.payments_available).toBe(true);
});

test("OXXO voucher issued → spot held for the voucher's life, payment pending, no registration yet", async ({ request }) => {
  const athlete = paid.athletes.oxxoHold;
  const res = await checkout(request, "oxxoHold", {
    categoryId: regular10k(),
    idempotencyKey: `${state.runId}-oxxo-hold`,
    paymentMethod: "oxxo",
  });
  expect(res.status(), await res.text()).toBe(200);
  const body = await res.json();
  expect(body.paymentMethod).toBe("oxxo");
  const piId = piIdOf(body.clientSecret);
  const pi = await stripe().paymentIntents.confirm(piId, {
    payment_method_data: {
      type: "oxxo",
      billing_details: { name: "E2E Hold", email: OXXO_EMAIL.never(state.runId) },
    },
  });
  expect(pi.status).toBe("requires_action");
  expect(pi.next_action?.type).toBe("oxxo_display_details");
  expect(pi.amount).toBe(body.amountCents);
  expect(pi.payment_method_types).toEqual(["oxxo"]);

  const issued = await request.post(url("checkout/async-issued"), {
    headers: bearer("oxxoHold"),
    data: { paymentPublicUuid: body.paymentPublicUuid },
  });
  expect(issued.status()).toBe(200);
  expect((await issued.json()).held).toBe(true);

  const [pay] = await paymentsFor(athlete.id, paid.eventId);
  expect(pay.status).toBe("processing");
  expect(pay.holds).toBe(1);
  const [hold] = await queryRows(
    `SELECT event_category_id, quantity, ABS(TIMESTAMPDIFF(MINUTE, expires_at, FROM_UNIXTIME(?))) AS drift_min
       FROM payment_capacity_holds WHERE payment_id = ?`,
    [pi.next_action!.oxxo_display_details!.expires_after, pay.id],
  );
  expect(Number(hold.event_category_id)).toBe(regular10k());
  expect(Number(hold.quantity)).toBe(1);
  expect(Number(hold.drift_min), "hold lasts until the voucher expires").toBeLessThanOrEqual(1);
  expect(await registrationsFor(athlete.id, paid.eventId)).toHaveLength(0);

  // The requires_action webhook is the server-side backup for the same hold (idempotent upsert).
  await waitWebhookProcessed(piId, "payment_intent.requires_action");
  const after = await paymentsFor(athlete.id, paid.eventId);
  expect(after).toHaveLength(1);
  expect(after[0].holds).toBe(1);

  // A voucher already issued cannot be swapped for card under the athlete.
  const sw = await request.post(url("checkout/payment-method"), {
    headers: bearer("oxxoHold"),
    data: { paymentPublicUuid: body.paymentPublicUuid, paymentMethod: "card" },
  });
  expect(sw.status()).toBe(409);
  expect((await sw.json()).code).toBe("payment_method_locked");
});

test("new checkout supersedes an issued OXXO voucher: its spot hold is released, the new attempt holds its own", async ({ request }) => {
  const athlete = paid.athletes.oxxoHold;
  const [old] = (await paymentsFor(athlete.id, paid.eventId)).filter((p) => p.status === "processing");
  expect(old, "previous test left an issued voucher").toBeTruthy();
  expect(old.holds).toBe(1);
  const heldBefore = await queryRows(
    "SELECT COALESCE(SUM(quantity),0) AS n FROM payment_capacity_holds WHERE event_category_id = ? AND athlete_id = ?",
    [regular10k(), athlete.id],
  );
  expect(Number(heldBefore[0].n)).toBe(1);

  // The athlete changes their mind and starts a new OXXO checkout (new idempotency key).
  const res = await checkout(request, "oxxoHold", {
    categoryId: regular10k(),
    idempotencyKey: `${state.runId}-oxxo-hold-2`,
    paymentMethod: "oxxo",
  });
  expect(res.status(), await res.text()).toBe(200);
  const body = await res.json();
  const piId = piIdOf(body.clientSecret);
  await stripe().paymentIntents.confirm(piId, {
    payment_method_data: { type: "oxxo", billing_details: { name: "E2E Holder Dos", email: OXXO_EMAIL.never(state.runId) } },
  });
  const issued = await request.post(url("checkout/async-issued"), {
    headers: bearer("oxxoHold"),
    data: { paymentPublicUuid: body.paymentPublicUuid },
  });
  expect(issued.status()).toBe(200);
  await waitWebhookProcessed(piId, "payment_intent.requires_action");

  const rows = await queryRows(
    `SELECT p.id, p.status, p.failure_code,
            (SELECT COUNT(*) FROM payment_capacity_holds h WHERE h.payment_id = p.id) AS holds
       FROM payments p WHERE p.athlete_id = ? AND p.event_id = ? ORDER BY p.id`,
    [athlete.id, paid.eventId],
  );
  const superseded = rows.find((r) => Number(r.id) === Number(old.id))!;
  expect(superseded.status).toBe("failed");
  expect(String(superseded.failure_code)).toMatch(/^superseded/);
  expect(Number(superseded.holds), "superseded voucher no longer blocks a spot").toBe(0);
  const current = rows.find((r) => r.status === "processing")!;
  expect(Number(current.holds)).toBe(1);

  // Exactly one spot is held for this athlete — not two.
  const heldAfter = await queryRows(
    "SELECT COALESCE(SUM(quantity),0) AS n FROM payment_capacity_holds WHERE event_category_id = ? AND athlete_id = ?",
    [regular10k(), athlete.id],
  );
  expect(Number(heldAfter[0].n)).toBe(1);
  expect(await registrationsFor(athlete.id, paid.eventId)).toHaveLength(0);
});

test("group order with paid lines (self + guest): one PaymentIntent, both registrations confirmed", async ({ request }) => {
  const buyer = paid.athletes.group;
  const guestEmail = `e2e-pay-guest-${state.runId}@test.local`;
  const res = await request.post(url("checkout"), {
    headers: bearer("group"),
    data: {
      idempotencyKey: `${state.runId}-group-paid`,
      paymentMethod: "card",
      lineItems: [
        { lineId: "self", participantType: "self", categoryId: regular10k(), fieldValues: { talla_playera: "L" } },
        {
          lineId: "g1",
          participantType: "guest",
          categoryId: paid.categoryIds["Medalla virtual"],
          fieldValues: { talla_playera: "S" },
          guest: { firstName: "Invitada", lastName: "Pago", email: guestEmail, dateOfBirth: "1993-04-04", gender: "female" },
        },
      ],
    },
  });
  expect(res.status(), await res.text()).toBe(200);
  const body = await res.json();
  expect(body.orderMode).toBe("group");
  expect(body.registrationAmountCents).toBe(55000 + 90000);
  const piId = piIdOf(body.clientSecret);
  const pi0 = await stripe().paymentIntents.retrieve(piId);
  expect(pi0.amount).toBe(body.amountCents);

  await payIntent(piId);
  const conf = await request.post(url("confirm"), { headers: bearer("group"), data: { paymentPublicUuid: body.paymentPublicUuid } });
  expect(conf.status(), await conf.text()).toBe(200);
  await waitWebhookProcessed(piId, "payment_intent.succeeded");

  const regs = await queryRows(
    `SELECT r.id, r.status, r.event_category_id, r.purchaser_athlete_id, r.order_id, a.email
       FROM registrations r JOIN athletes a ON a.id = r.athlete_id
      WHERE r.event_id = ? AND r.purchaser_athlete_id = ? ORDER BY r.id`,
    [paid.eventId, buyer.id],
  );
  expect(regs.map((r) => [r.status, Number(r.event_category_id)])).toEqual([
    ["confirmed", regular10k()],
    ["confirmed", paid.categoryIds["Medalla virtual"]],
  ]);
  expect(regs[1].email).toBe(guestEmail);
  expect(regs[0].order_id).toBeTruthy();
  expect(regs[0].order_id).toBe(regs[1].order_id);

  const pays = await paymentsFor(buyer.id, paid.eventId);
  expect(pays.map((p) => p.status)).toEqual(["succeeded"]);
  expect(pays[0].amount_cents).toBe(body.amountCents);
  const pi = await stripe().paymentIntents.retrieve(piId);
  expectConnectWiring(pi, paid, pays[0].service_fee_cents);
  expect((await stripe().charges.list({ payment_intent: piId })).data).toHaveLength(1);

  // Emails go out after commit (inside the transaction they read uncommitted rows and never
  // sent): one confirmation per registration + one order summary, despite confirm + webhook.
  const mails = await queryRows(
    `SELECT JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.type')) AS type, COUNT(*) AS n
       FROM notification_queue
      WHERE (JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.type')) = 'registration_confirmed'
             AND JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.registration_id')) IN
                 (SELECT CAST(id AS CHAR) FROM registrations WHERE order_id = ?))
         OR (JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.type')) = 'group_order_summary'
             AND JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.order_id')) = ?)
      GROUP BY 1 ORDER BY 1`,
    [regs[0].order_id, String(regs[0].order_id)],
  );
  expect(mails.map((m) => [m.type, Number(m.n)])).toEqual([
    ["group_order_summary", 1],
    ["registration_confirmed", 2],
  ]);
  // Each participant's confirmation carries its own QR pass.
  for (const r of regs) await expectTicketAttachments(r.id);
});

/**
 * Prod incident (Dec 2026): the client confirm and the payment_intent.succeeded webhook for one
 * payment ran at the same time in one Vercel instance (pool of 2 connections) and BOTH hung until
 * the 30s function limit — registration committed, confirmation email never sent, webhook row
 * stuck in 'processing'. The dev server runs with DB_POOL_CONNECTION_LIMIT=2 (playwright.config)
 * so this reproduces it: two confirms + a signed webhook for the same PaymentIntent, all at once.
 */
test("concurrent confirm ×2 + webhook for one payment: all answer fast, one registration, one email", async ({ request }) => {
  const secret = process.env.E2E_STRIPE_WEBHOOK_SECRET;
  test.skip(!secret, "needs the stripe listen webhook secret");
  const athlete = paid.athletes.race;
  const res = await checkout(request, "race", {
    categoryId: regular10k(),
    idempotencyKey: `${state.runId}-race`,
    paymentMethod: "card",
  });
  expect(res.status(), await res.text()).toBe(200);
  const body = await res.json();
  const piId = piIdOf(body.clientSecret);
  const pi = await payIntent(piId);
  expect(pi.status).toBe("succeeded");

  // Our own signed delivery of the succeeded event (the CLI forwards Stripe's too, any moment now).
  const payload = JSON.stringify({
    id: `evt_e2e_race_${state.runId}`,
    object: "event",
    type: "payment_intent.succeeded",
    created: Math.floor(Date.now() / 1000),
    livemode: false,
    api_version: "2024-06-20",
    data: { object: pi },
  });
  const signature = stripe().webhooks.generateTestHeaderString({ payload, secret: secret! });
  const timed = async <T>(fn: () => Promise<T>) => {
    const t0 = Date.now();
    const value = await fn();
    return { value, ms: Date.now() - t0 };
  };
  const confirm = () =>
    timed(() =>
      request.post(url("confirm"), {
        headers: bearer("race"),
        data: { paymentPublicUuid: body.paymentPublicUuid },
        timeout: 35_000,
      }),
    );
  const webhook = () =>
    timed(() =>
      request.post("/api/webhooks/stripe", {
        headers: { "stripe-signature": signature, "content-type": "application/json" },
        data: payload,
        timeout: 35_000,
      }),
    );
  const [c1, wh, c2] = await Promise.all([confirm(), webhook(), confirm()]);

  for (const [name, r] of [["confirm#1", c1], ["webhook", wh], ["confirm#2", c2]] as const) {
    expect(r.value.status(), `${name}: ${await r.value.text()}`).toBe(200);
    expect(r.ms, `${name} took ${r.ms}ms`).toBeLessThan(10_000);
  }
  const reg1 = (await c1.value.json()).registration;
  const reg2 = (await c2.value.json()).registration;
  expect(reg1.status).toBe("confirmed");
  expect(reg2.public_uuid).toBe(reg1.public_uuid);

  await waitWebhookProcessed(piId, "payment_intent.succeeded");
  const [ours] = await queryRows("SELECT status FROM stripe_webhook_events WHERE stripe_event_id = ?", [
    `evt_e2e_race_${state.runId}`,
  ]);
  expect(ours.status).toBe("processed");

  const regs = await registrationsFor(athlete.id, paid.eventId);
  expect(regs).toHaveLength(1);
  const pays = await paymentsFor(athlete.id, paid.eventId);
  expect(pays.map((p) => [p.status, Number(p.registration_id)])).toEqual([["succeeded", Number(regs[0].id)]]);
  expect((await stripe().charges.list({ payment_intent: piId })).data).toHaveLength(1);

  // Exactly one confirmation email attempt for the registration (all three paths ask for it).
  const mails = await queryRows(
    `SELECT status FROM notification_queue
      WHERE JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.type')) = 'registration_confirmed'
        AND JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.registration_id')) = ?`,
    [String(regs[0].id)],
  );
  expect(mails).toHaveLength(1);
  expect(["sent", "pending"]).toContain(mails[0].status);

  // The confirmation is the ticket email: inline QR (cid) + printable PDF pass (manifest on the row).
  await expect
    .poll(
      async () =>
        (
          await queryRows(
            `SELECT status FROM notification_queue
              WHERE JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.type')) = 'registration_confirmed'
                AND JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.registration_id')) = ?`,
            [String(regs[0].id)],
          )
        )[0]?.status,
      { timeout: 20_000 },
    )
    .toBe("sent");
  await expectTicketAttachments(regs[0].id);

  // Destination charge: Connect ids are backfilled after commit (no Stripe call inside the txn).
  if (paid.rail === "destination") {
    const [row] = await queryRows("SELECT stripe_transfer_id FROM payments WHERE id = ?", [pays[0].id]);
    expect(String(row.stripe_transfer_id ?? "")).toMatch(/^tr_/);
  }
});

/** notification_queue manifest of the confirmation email: QR inline PNG + PDF pass, no bytes. */
async function expectTicketAttachments(registrationId: number | string) {
  await expect
    .poll(
      async () => {
        const rows = await queryRows(
          `SELECT JSON_EXTRACT(payload_json, '$.attachments') AS attachments FROM notification_queue
            WHERE JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.type')) = 'registration_confirmed'
              AND JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.registration_id')) = ?
              AND status = 'sent'
            ORDER BY id DESC LIMIT 1`,
          [String(registrationId)],
        );
        const raw = rows[0]?.attachments;
        const list = (typeof raw === "string" ? JSON.parse(raw) : raw) as
          | Array<{ content_type: string; inline: boolean; content_id: string | null; bytes: number }>
          | null
          | undefined;
        return (list ?? []).map((a) => `${a.content_type}:${a.inline ? a.content_id : "file"}:${a.bytes > 0}`);
      },
      { timeout: 20_000 },
    )
    .toEqual(expect.arrayContaining(["image/png:triboo-ticket-qr:true", "application/pdf:file:true"]));
}
