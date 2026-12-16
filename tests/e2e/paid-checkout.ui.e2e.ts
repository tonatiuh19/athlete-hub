/**
 * Paid checkout through the real wizard + Stripe Payment Element (Stripe TEST mode, real webhooks
 * via `stripe listen`). Fixture: state.paid (see support/seed.ts → seedPaid).
 *   card 4242 (desktop + mobile) · decline 0002 → retry · 3DS 3184 (fail → complete)
 *   OXXO paid / expired via Stripe's test emails · OXXO hidden above MX$10,000 · no SPEI
 *   sold-out tier handover charges the next tier's price
 */
import { expect, test } from "@playwright/test";
import { closeDb, queryRows } from "./support/db";
import {
  CARDS,
  OXXO_EMAIL,
  answer3DS,
  card,
  closeOxxoVoucher,
  expectCheckoutBreakdown,
  expectConnectWiring,
  expectPaymentError,
  fillCard,
  fillOxxo,
  openPaidCheckout,
  payButton,
  payIntent,
  paymentsFor,
  poll,
  PRICE_SHOTS_DIR,
  registrationsFor,
  shownTotalCents,
  stripe,
  waitWebhookProcessed,
} from "./support/paid";
import { loadState } from "./support/state";

const state = loadState();
const paid = state.paid!;

test.skip(!paid, "paid fixture disabled (E2E_SKIP_PAID=1)");
test.afterAll(async () => {
  await closeDb();
});

const desktopOnly = (name: string) =>
  test.skip(name !== "desktop", "paid UI edge cases run on desktop; mobile covers card success");

test("card 4242: checkout itemizes ticket + fees, pays that total, confirms the registration, webhook processed", async ({ page }, info) => {
  const who = info.project.name === "mobile" ? "cardMobile" : "cardDesktop";
  const athlete = paid.athletes[who];
  const dialog = await openPaidCheckout(page, paid, who, "10K · Regular");
  // Card is preselected; SPEI is not offered for this event (card + oxxo only).
  await expect(dialog.getByRole("radio", { name: /Tarjeta/ })).toHaveAttribute("aria-checked", "true");
  await expect(dialog.getByRole("radio", { name: /SPEI|Transferencia/ })).toHaveCount(0);
  const total = await shownTotalCents(dialog);
  // Itemized breakdown (visible before the pay button): ticket $550 + fees = Pay total.
  const bd = await expectCheckoutBreakdown(dialog, total, "tarjeta");
  await expect(bd.getByTestId("checkout-line-ticket")).toHaveAttribute("data-cents", "55000");
  await bd.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${PRICE_SHOTS_DIR}/checkout-card-${info.project.name}.png` });

  await fillCard(page, CARDS.visa);
  // Double click: the button locks while confirming → a single charge.
  await payButton(dialog).dblclick();
  await expect(dialog.getByText("¡Estás inscrito!")).toBeVisible({ timeout: 45_000 });
  await expect(dialog.getByText("10K · Regular").first()).toBeVisible();

  const pays = await paymentsFor(athlete.id, paid.eventId);
  const ok = pays.filter((p) => p.status === "succeeded");
  expect(ok, JSON.stringify(pays)).toHaveLength(1);
  const pay = ok[0];
  expect(pay.amount_cents).toBe(total);
  expect(pay.registration_amount_cents).toBe(55000);
  expect(pay.payment_method_type).toBe("card");
  expect(pay.holds).toBe(0);

  const regs = await registrationsFor(athlete.id, paid.eventId);
  expect(regs).toHaveLength(1);
  expect(regs[0].status).toBe("confirmed");
  expect(regs[0].event_category_id).toBe(paid.categoryIds["10K · Regular"]);
  expect(regs[0].payment_id).toBe(pay.id);

  const pi = await stripe().paymentIntents.retrieve(pay.stripe_payment_intent_id!, { expand: ["latest_charge"] });
  expect(pi.status).toBe("succeeded");
  expect(pi.amount).toBe(total);
  expect(pi.currency).toBe("mxn");
  expect(pi.payment_method_types).toEqual(["card"]);
  expect(pi.metadata.payment_public_uuid).toBe(pay.public_uuid);
  expectConnectWiring(pi, paid, pay.service_fee_cents);
  const charges = await stripe().charges.list({ payment_intent: pi.id });
  expect(charges.data.filter((c) => c.paid)).toHaveLength(1);

  // The late payment_intent.succeeded webhook is processed idempotently (no second registration).
  await waitWebhookProcessed(pi.id, "payment_intent.succeeded");
  expect(await registrationsFor(athlete.id, paid.eventId)).toHaveLength(1);
});

test("declined card shows an inline error, nothing is registered, retry with 4242 succeeds", async ({ page }, info) => {
  desktopOnly(info.project.name);
  const athlete = paid.athletes.decline;
  const dialog = await openPaidCheckout(page, paid, "decline", "10K · Regular");
  await fillCard(page, CARDS.declined);
  await payButton(dialog).click();
  await expectPaymentError(page, dialog);
  await expect(dialog.getByText("Pago fallido")).toHaveCount(0); // recoverable inline, not a dead end
  expect(await registrationsFor(athlete.id, paid.eventId)).toHaveLength(0);
  let pays = await paymentsFor(athlete.id, paid.eventId);
  expect(pays.filter((p) => p.status === "succeeded")).toHaveLength(0);
  expect(pays.reduce((n, p) => n + Number(p.holds), 0)).toBe(0);

  await fillCard(page, CARDS.visa);
  await payButton(dialog).click();
  await expect(dialog.getByText("¡Estás inscrito!")).toBeVisible({ timeout: 45_000 });
  const regs = await registrationsFor(athlete.id, paid.eventId);
  expect(regs).toHaveLength(1);
  expect(regs[0].status).toBe("confirmed");
  pays = await paymentsFor(athlete.id, paid.eventId);
  const ok = pays.filter((p) => p.status === "succeeded");
  expect(ok).toHaveLength(1);
  // Same PaymentIntent retried (no orphan intent left behind for the athlete).
  const pi = await stripe().paymentIntents.retrieve(ok[0].stripe_payment_intent_id!);
  const charges = await stripe().charges.list({ payment_intent: pi.id });
  expect(charges.data.map((c) => c.status).sort()).toEqual(["failed", "succeeded"]);
  expectConnectWiring(pi, paid, ok[0].service_fee_cents);
});

test("3DS card: failed challenge stays recoverable, completed challenge registers", async ({ page }, info) => {
  desktopOnly(info.project.name);
  const athlete = paid.athletes.threeDS;
  const dialog = await openPaidCheckout(page, paid, "threeDS", "10K · Regular");
  await fillCard(page, CARDS.threeDS);
  await payButton(dialog).click();
  await answer3DS(page, "fail");
  await expectPaymentError(page, dialog);
  await expect(dialog.getByText("Pago fallido")).toHaveCount(0);
  expect(await registrationsFor(athlete.id, paid.eventId)).toHaveLength(0);

  await payButton(dialog).click();
  await answer3DS(page, "complete");
  await expect(dialog.getByText("¡Estás inscrito!")).toBeVisible({ timeout: 45_000 });
  const regs = await registrationsFor(athlete.id, paid.eventId);
  expect(regs.map((r) => r.status)).toEqual(["confirmed"]);
  const ok = (await paymentsFor(athlete.id, paid.eventId)).filter((p) => p.status === "succeeded");
  expect(ok).toHaveLength(1);
});

test("OXXO: voucher issued at the OXXO total, spot held, paid via webhook → confirmed, hold released", async ({ page }, info) => {
  desktopOnly(info.project.name);
  test.setTimeout(240_000); // Stripe settles test vouchers asynchronously (seconds … ~2 min)
  const athlete = paid.athletes.oxxoPaid;
  const dialog = await openPaidCheckout(page, paid, "oxxoPaid", "10K · Regular");
  const cardTotal = await shownTotalCents(dialog);
  await dialog.getByRole("radio", { name: /OXXO/ }).click();
  await expect(dialog.getByRole("radio", { name: /OXXO/ })).toHaveAttribute("aria-checked", "true");
  await expect(dialog.getByText(/ficha para pagar en efectivo/)).toBeVisible();
  const oxxoTotal = await shownTotalCents(dialog);
  expect(oxxoTotal).not.toBe(cardTotal); // processor fee differs per method
  const bd = await expectCheckoutBreakdown(dialog, oxxoTotal, "OXXO");
  await expect(bd.getByTestId("checkout-line-ticket")).toHaveAttribute("data-cents", "55000");
  await bd.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${PRICE_SHOTS_DIR}/checkout-oxxo-${info.project.name}.png` });

  await fillOxxo(page, OXXO_EMAIL.paid(state.runId));
  const issued = page.waitForResponse((r) => r.url().endsWith("/register/checkout/async-issued"));
  await payButton(dialog).click();
  const voucher = await closeOxxoVoucher(page);
  expect(voucher.amountText).toMatch(/OXXO/);
  await expect(dialog.getByText("Tu ficha OXXO está lista")).toBeVisible({ timeout: 20_000 });
  await expect(dialog.getByText(/Tu lugar está apartado hasta/)).toBeVisible();
  const issuedRes = await issued;
  expect(issuedRes.status()).toBe(200);

  const [pay] = (await paymentsFor(athlete.id, paid.eventId)).filter((p) => p.payment_method_type === "oxxo" && p.status !== "failed");
  expect(pay.amount_cents).toBe(oxxoTotal);
  const pi = await stripe().paymentIntents.retrieve(pay.stripe_payment_intent_id!);
  expect(pi.payment_method_types).toEqual(["oxxo"]);
  expect(pi.amount).toBe(oxxoTotal);
  expectConnectWiring(pi, paid, pay.service_fee_cents);

  // succeed_immediately → payment_intent.succeeded a few seconds later → finalize via webhook.
  await waitWebhookProcessed(pi.id, "payment_intent.succeeded", 200_000);
  const final = await poll(
    () => paymentsFor(athlete.id, paid.eventId),
    (rows) => rows.some((p) => p.id === pay.id && p.status === "succeeded"),
    { what: "OXXO payment succeeded" },
  );
  expect(final.find((p) => p.id === pay.id)!.holds).toBe(0);
  const regs = await registrationsFor(athlete.id, paid.eventId);
  expect(regs).toHaveLength(1);
  expect(regs[0].status).toBe("confirmed");
  expect(regs[0].payment_id).toBe(pay.id);
});

test("OXXO expired voucher: payment failed, hold released, no registration", async ({ page }, info) => {
  desktopOnly(info.project.name);
  test.setTimeout(240_000); // Stripe expires test vouchers asynchronously (seconds … ~2 min)
  const athlete = paid.athletes.oxxoExpired;
  const dialog = await openPaidCheckout(page, paid, "oxxoExpired", "10K · Regular");
  await dialog.getByRole("radio", { name: /OXXO/ }).click();
  await expect(dialog.getByRole("radio", { name: /OXXO/ })).toHaveAttribute("aria-checked", "true");
  await fillOxxo(page, OXXO_EMAIL.expired(state.runId));
  await payButton(dialog).click();
  await closeOxxoVoucher(page);
  await expect(dialog.getByText("Tu ficha OXXO está lista")).toBeVisible({ timeout: 20_000 });

  const [pay] = (await paymentsFor(athlete.id, paid.eventId)).filter((p) => p.payment_method_type === "oxxo" && p.stripe_payment_intent_id);
  const piId = pay.stripe_payment_intent_id!;
  const final = await poll(
    () => paymentsFor(athlete.id, paid.eventId),
    (rows) => rows.some((p) => p.stripe_payment_intent_id === piId && p.status === "failed"),
    { timeoutMs: 200_000, what: "expired OXXO payment marked failed" },
  );
  expect(final.reduce((n, p) => n + Number(p.holds), 0)).toBe(0);
  expect(await registrationsFor(athlete.id, paid.eventId)).toHaveLength(0);
});

test("OXXO is not offered above MX$10,000 and the API refuses it", async ({ page, request }, info) => {
  desktopOnly(info.project.name);
  const dialog = await openPaidCheckout(page, paid, "oxxoLimit", "Experiencia VIP");
  expect(await shownTotalCents(dialog)).toBeGreaterThan(1_000_000);
  await expect(dialog.getByRole("radio", { name: /OXXO/ })).toHaveCount(0);
  await expect(dialog.getByRole("radio", { name: /SPEI|Transferencia/ })).toHaveCount(0);

  const res = await request.post(`/api/events/${paid.eventSlug}/register/checkout`, {
    headers: { Authorization: `Bearer ${paid.athletes.oxxoLimit.token}` },
    data: {
      categoryId: paid.categoryIds["Experiencia VIP"],
      fieldValues: { talla_playera: "M" },
      idempotencyKey: `${state.runId}-vip-oxxo`,
      paymentMethod: "oxxo",
    },
  });
  expect(res.status()).toBe(400);
  expect((await res.json()).code).toBe("payment_method_amount_limit");
});

test("sold-out tier hands over: the athlete is charged the next tier's price", async ({ page, request }, info) => {
  desktopOnly(info.project.name);
  const regular = paid.categoryIds["5K · Regular"];
  const extemp = paid.categoryIds["5K · Extemporánea"];
  // A rival takes the only 5K · Regular spot (paid at API level).
  await queryRows("UPDATE event_categories SET capacity = 1 WHERE id = ?", [regular]);
  try {
    const rival = paid.athletes.tierRival;
    const co = await request.post(`/api/events/${paid.eventSlug}/register/checkout`, {
      headers: { Authorization: `Bearer ${rival.token}` },
      data: { categoryId: regular, fieldValues: { talla_playera: "S" }, idempotencyKey: `${state.runId}-rival`, paymentMethod: "card" },
    });
    expect(co.status(), await co.text()).toBe(200);
    const rivalCheckout = await co.json();
    await payIntent(String(rivalCheckout.clientSecret).split("_secret_")[0]);
    const conf = await request.post(`/api/events/${paid.eventSlug}/register/confirm`, {
      headers: { Authorization: `Bearer ${rival.token}` },
      data: { paymentPublicUuid: rivalCheckout.paymentPublicUuid },
    });
    expect(conf.status(), await conf.text()).toBe(200);

    // The sold-out tier is refused at the API…
    const tier = paid.athletes.tier;
    const soldOut = await request.post(`/api/events/${paid.eventSlug}/register/checkout`, {
      headers: { Authorization: `Bearer ${tier.token}` },
      data: { categoryId: regular, fieldValues: { talla_playera: "S" }, idempotencyKey: `${state.runId}-tier-soldout`, paymentMethod: "card" },
    });
    expect(soldOut.status()).toBe(409);

    // …and the page now sells 5K · Extemporánea at its own (higher) price.
    const dialog = await openPaidCheckout(page, paid, "tier", "5K · Extemporánea");
    const total = await shownTotalCents(dialog);
    await expect(card(page, "5K · Regular")).toHaveCount(0);
    await fillCard(page, CARDS.visa);
    await payButton(dialog).click();
    await expect(dialog.getByText("¡Estás inscrito!")).toBeVisible({ timeout: 45_000 });

    const regs = await registrationsFor(tier.id, paid.eventId);
    expect(regs).toHaveLength(1);
    expect(regs[0].event_category_id).toBe(extemp);
    expect(regs[0].price_cents).toBe(35000);
    const [pay] = (await paymentsFor(tier.id, paid.eventId)).filter((p) => p.status === "succeeded");
    expect(pay.registration_amount_cents).toBe(35000);
    expect(pay.amount_cents).toBe(total);
    const pi = await stripe().paymentIntents.retrieve(pay.stripe_payment_intent_id!);
    expect(pi.amount).toBe(total);
  } finally {
    await queryRows("UPDATE event_categories SET capacity = NULL WHERE id = ?", [regular]);
  }
});
