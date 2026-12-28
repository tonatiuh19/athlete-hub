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
  expectCheckoutBreakdown,
  expectConnectWiring,
  expectOwnVoucher,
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
import { loadState, signInAs } from "./support/state";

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
  await expectOwnVoucher(page, dialog);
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
  await expectOwnVoucher(page, dialog);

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

test("OXXO voucher is Triboo's: event name and contact, real reference, reopens, prints, survives a reload", async ({ page, request }, info) => {
  test.setTimeout(150_000);
  const who = info.project.name === "mobile" ? "oxxoVoucherMobile" : "oxxoVoucher";
  const shot = (name: string) => `${PRICE_SHOTS_DIR}/voucher-${name}-${info.project.name}.png`;
  const contact = "organizer-help@test.local";
  await queryRows("UPDATE events SET support_email = ? WHERE id = ?", [contact, paid.eventId]);
  const dialog = await openPaidCheckout(page, paid, who, "10K · Regular");
  await dialog.getByRole("radio", { name: /OXXO/ }).click();
  await expect(dialog.getByRole("radio", { name: /OXXO/ })).toHaveAttribute("aria-checked", "true");
  const total = await shownTotalCents(dialog);
  await fillOxxo(page, OXXO_EMAIL.never(`${state.runId}-${info.project.name}`));
  await payButton(dialog).click();
  const voucher = await expectOwnVoucher(page, dialog);

  const [pay] = (await paymentsFor(paid.athletes[who].id, paid.eventId)).filter((p) => p.stripe_payment_intent_id);
  const pi = await stripe().paymentIntents.retrieve(pay.stripe_payment_intent_id!);
  const reference = pi.next_action!.oxxo_display_details!.number!;
  await expect(voucher).toHaveAttribute("data-status", "open");
  await expect(voucher.getByRole("heading", { name: paid.eventTitle })).toBeVisible();
  await expect(voucher.getByText(contact)).toBeVisible();
  await expect(voucher.getByTestId("oxxo-barcode")).toBeVisible();
  expect((await voucher.getByTestId("oxxo-reference").innerText()).replace(/\s/g, "")).toBe(reference);
  const cents = (s: string) => Math.round(Number(s.replace(/[^\d.]/g, "")) * 100);
  expect(cents(await voucher.getByTestId("oxxo-amount").innerText())).toBe(total);
  expect(pi.amount).toBe(total);
  await expect(dialog.getByText("Tu ficha OXXO está lista")).toBeInViewport();
  await expect(dialog.getByText(/Tu lugar está apartado hasta .*23:59/)).toBeVisible();
  await page.screenshot({ path: shot("issued"), animations: "disabled" });
  await voucher.getByTestId("oxxo-barcode").scrollIntoViewIfNeeded();
  await page.screenshot({ path: shot("checkout"), animations: "disabled" });

  // The public endpoint carries nothing about the athlete.
  const api = await request.get(`/api/vouchers/${pay.public_uuid}`);
  expect(api.status()).toBe(200);
  expect(api.headers()["cache-control"]).toContain("no-store");
  expect(await api.text()).not.toMatch(/E2E Oxxo Atleta|fill_never/);
  expect((await request.get("/api/vouchers/00000000-0000-4000-8000-000000000000")).status()).toBe(404);

  // Reload: the runner sees the same voucher, not an empty payment form.
  await page.reload();
  await expect(page.getByRole("dialog").getByTestId("oxxo-reference")).toBeVisible({ timeout: 30_000 });
  await expect(payButton(page.getByRole("dialog"))).toHaveCount(0);

  // Own page: opens without a session, fits the screen, prints on one sheet.
  await page.context().clearCookies();
  await page.goto(`/voucher/${pay.public_uuid}`);
  await expect(page.getByTestId("oxxo-reference")).toBeVisible({ timeout: 30_000 });
  await expect(page).toHaveTitle(new RegExp(paid.eventTitle.replace(/[^\w ]/g, ".")));
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: shot("page"), fullPage: true, animations: "disabled" });
  await page.evaluate(() => document.documentElement.classList.add("dark"));
  await page.screenshot({ path: shot("dark"), fullPage: true, animations: "disabled" });
  // Dark theme must still print dark ink on white paper.
  if (info.project.name === "desktop") await page.pdf({ path: shot("print-dark").replace(".png", ".pdf"), format: "Letter" });
  await page.evaluate(() => document.documentElement.classList.remove("dark"));
  if (info.project.name === "desktop") await page.pdf({ path: shot("print").replace(".png", ".pdf"), format: "Letter" });

  // Superseded by a newer purchase: no barcode left to pay by mistake.
  await queryRows("UPDATE payments SET status = 'failed', failure_code = 'superseded_voucher_open' WHERE id = ?", [pay.id]);
  await page.reload();
  await expect(page.getByTestId("oxxo-voucher")).toHaveAttribute("data-status", "replaced", { timeout: 30_000 });
  await expect(page.getByTestId("oxxo-barcode")).toHaveCount(0);
});

test("group order: OXXO voucher is Triboo's and names what was bought", async ({ page }, info) => {
  desktopOnly(info.project.name);
  test.setTimeout(150_000);
  await signInAs(page, "athlete", paid.athletes.oxxoGroup.token);
  await page.goto(`/events/${paid.eventSlug}`);
  await page.getByRole("tab", { name: "Precios" }).click();
  page.setDefaultTimeout(15_000);
  await page.getByRole("button", { name: "Inscribir a mi familia / grupo" }).filter({ visible: true }).first().click();
  const dialog = page.getByRole("dialog");
  const includeMe = dialog.getByRole("checkbox", { name: "Incluirme en este pedido" });
  if (await includeMe.isChecked()) await includeMe.click();
  await dialog.getByRole("button", { name: "Una persona menos" }).click();
  await dialog.getByRole("button", { name: "Continuar", exact: true }).click();
  await dialog.locator("[id$='-first-name']").first().fill("Grupo");
  await dialog.locator("[id$='-last-name']").first().fill(`E2E${state.runId}`);
  await dialog.locator("[id$='-email']").first().fill(`e2e-${state.runId}-oxxo-group@test.local`);
  await dialog.locator("[id$='-dob']").first().click();
  await page.locator("select").filter({ visible: true }).last().selectOption("1990");
  await page.getByRole("gridcell").getByRole("button", { name: /\b15\b/ }).first().click();
  await dialog.getByRole("radio", { name: "Masculino" }).or(dialog.getByRole("button", { name: "Masculino", exact: true })).first().click();
  await dialog.getByRole("combobox").last().click();
  await page.getByRole("option", { name: /^10K · Regular/ }).click();
  await dialog.getByRole("button", { name: "Continuar a preguntas" }).click();
  await expect(dialog.getByText("Talla de playera").first()).toBeVisible();
  await dialog.getByRole("combobox").last().click();
  await page.getByRole("option", { name: "M", exact: true }).click();
  await dialog.getByRole("button", { name: "Revisar pedido" }).click();
  // Same distance guard as a single registration.
  await dialog.getByTestId("group-distance-confirm").getByRole("checkbox").click();
  await payButton(dialog).click(); // review → payment step
  await dialog.getByRole("radio", { name: /OXXO/ }).click();
  await expect(dialog.getByRole("radio", { name: /OXXO/ })).toHaveAttribute("aria-checked", "true");
  await fillOxxo(page, OXXO_EMAIL.never(`${state.runId}-group`));
  await payButton(dialog).click();
  const voucher = await expectOwnVoucher(page, dialog);
  await expect(voucher).toHaveAttribute("data-status", "open");
  await expect(dialog.getByText("Tu ficha OXXO está lista")).toBeInViewport();
  await expect(voucher.getByText("1 × 10K · Regular")).toBeVisible();
  await expect(voucher.getByTestId("oxxo-barcode")).toBeVisible();
  await page.screenshot({ path: `${PRICE_SHOTS_DIR}/voucher-group.png`, animations: "disabled" });
});

test("staff set the voucher's support email from the event editor", async ({ page }, info) => {
  desktopOnly(info.project.name);
  const saved = async () =>
    (await queryRows("SELECT support_email FROM events WHERE id = ?", [state.eventId]))[0].support_email;
  // Published events are read-only for organizers without the edit permission: use an admin.
  test.skip(!state.tokens.admin, "no admin session available");
  await signInAs(page, "admin", state.tokens.admin!);
  await page.goto(`/staff/events/${state.eventId}/edit?tab=registration`);
  page.setDefaultTimeout(15_000);
  const field = page.locator("#support_email");
  await expect(field).toBeVisible({ timeout: 30_000 });
  await field.fill("no-es-correo");
  await field.blur();
  await expect(page.getByText("Escribe un correo válido").first()).toBeVisible();
  await field.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${PRICE_SHOTS_DIR}/staff-support-email.png` });
  await field.fill("carrera@test.local");
  await page.getByRole("button", { name: /^Guardar/ }).filter({ visible: true }).first().click();
  await expect.poll(saved, { timeout: 20_000 }).toBe("carrera@test.local");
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
