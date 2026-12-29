/**
 * A price stage closes while someone is checking out (Raíces del Sol, Dec 2026): Preventa ended with
 * the payment form open. Before: a card was charged and refunded without a registration, and an
 * OXXO voucher could still be issued at the old price days later.
 */
import { expect, test, type Page } from "@playwright/test";
import mysql from "mysql2/promise";
import { cancelClosedStagePayments } from "../../server/salesStage";
import { closeDb, queryRows } from "./support/db";
import {
  CARDS,
  OXXO_EMAIL,
  PRICE_SHOTS_DIR,
  answer3DS,
  fillCard,
  fillOxxo,
  openPaidCheckout,
  payButton,
  paymentsFor,
  registrationsFor,
  shownTotalCents,
  stripe,
} from "./support/paid";
import { loadState, signInAs } from "./support/state";

const state = loadState();
const paid = state.paid!;
const PREVENTA = "10K · Preventa";
const REGULAR = "10K · Regular";
const preventa = () => paid.categoryIds[PREVENTA];
const regular = () => paid.categoryIds[REGULAR];

test.skip(!paid, "paid fixture disabled (E2E_SKIP_PAID=1)");
const desktopOnly = (name: string) => test.skip(name !== "desktop", "runs once, on desktop");

/** Preventa sells until `at`; Regular opens right after. */
async function preventaEnds(at: number) {
  const utc = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace("T", " ");
  await queryRows("UPDATE event_categories SET registration_closes_at = ? WHERE id = ?", [utc(at), preventa()]);
  await queryRows("UPDATE event_categories SET registration_opens_at = ? WHERE id = ?", [utc(at), regular()]);
}
const openPreventa = () => preventaEnds(Date.now() + 86_400_000);
const closePreventa = () => preventaEnds(Date.now() - 2_000);

const api = (p: string) => `/api/events/${paid.eventSlug}/register/${p}`;
const bearer = (key: keyof typeof paid.athletes) => ({ Authorization: `Bearer ${paid.athletes[key].token}` });
const pay = async (key: keyof typeof paid.athletes) => paymentsFor(paid.athletes[key].id, paid.eventId);
const piOf = (clientSecret: string) => clientSecret.split("_secret_")[0];

async function acceptNewPrice(page: Page, shot?: string) {
  const dialog = page.getByRole("dialog");
  const notice = dialog.getByTestId("stage-change");
  await expect(notice).toBeVisible({ timeout: 20_000 });
  await expect(notice).toContainText("Preventa terminó");
  await expect(notice).toContainText("$430");
  await expect(notice).toContainText("$550");
  // In sight without scrolling: Pay is locked, so the reason and the way out must be visible.
  await expect(notice.getByRole("button", { name: "Aceptar el nuevo precio" })).toBeInViewport({ ratio: 1 });
  if (shot) await page.screenshot({ path: `${PRICE_SHOTS_DIR}/${shot}.png`, animations: "disabled" });
  return { dialog, notice };
}

test.beforeEach(openPreventa);
test.afterAll(async () => {
  await preventaEnds(Date.now() - 2 * 86_400_000);
  await closeDb();
});

test("card form left open: no charge at the old price, moves to Regular and pays it", async ({ page }, info) => {
  test.setTimeout(120_000);
  const mobile = info.project.name === "mobile";
  const who = mobile ? "stageCardMobile" : "stageCardDesktop";
  await openPaidCheckout(page, paid, who, PREVENTA);
  const oldTotal = await shownTotalCents(page.getByRole("dialog"));
  const [old] = await pay(who);
  const newCheckouts: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/register/checkout")) newCheckouts.push(r.postDataJSON().idempotencyKey);
  });
  await closePreventa();
  await fillCard(page, CARDS.visa);
  await payButton(page.getByRole("dialog")).click();

  const { dialog, notice } = await acceptNewPrice(page, `stage-change-${info.project.name}`);
  expect((await stripe().charges.list({ payment_intent: old.stripe_payment_intent_id! })).data).toHaveLength(0);
  expect(await registrationsFor(paid.athletes[who].id, paid.eventId)).toHaveLength(0);

  expect(newCheckouts, "no checkout at the new price before it is accepted").toEqual([]);

  // Payment stays locked until the new price is accepted; the typed answer is still there.
  const next = dialog.getByRole("button", { name: /^Continuar/ });
  await expect(next).toBeDisabled();
  await expect(dialog.getByRole("combobox").first()).toHaveText("M");
  await notice.getByRole("button", { name: "Aceptar el nuevo precio" }).click();
  await next.click();
  const total = await shownTotalCents(dialog);
  expect(total).toBeGreaterThan(oldTotal);
  await fillCard(page, CARDS.visa);
  await payButton(dialog).click();
  await expect(dialog.getByText("¡Estás inscrito!")).toBeVisible({ timeout: 45_000 });

  const regs = await registrationsFor(paid.athletes[who].id, paid.eventId);
  expect(regs.map((r) => [r.status, r.event_category_id, r.price_cents])).toEqual([["confirmed", regular(), 55000]]);
  const rows = await pay(who);
  expect(rows.filter((p) => p.status === "succeeded").map((p) => p.amount_cents)).toEqual([total]);
  expect((await stripe().paymentIntents.retrieve(old.stripe_payment_intent_id!)).status).toBe("canceled");
});

test("OXXO form left open: no voucher at the old price", async ({ page }, info) => {
  desktopOnly(info.project.name);
  test.setTimeout(120_000);
  const dialog = await openPaidCheckout(page, paid, "stageOxxo", PREVENTA);
  await dialog.getByRole("radio", { name: /OXXO/ }).click();
  await expect(dialog.getByRole("radio", { name: /OXXO/ })).toHaveAttribute("aria-checked", "true");
  await fillOxxo(page, OXXO_EMAIL.never(`${state.runId}-stage`));
  await closePreventa();
  await payButton(dialog).click();
  await acceptNewPrice(page);
  const rows = await pay("stageOxxo");
  for (const p of rows) {
    if (!p.stripe_payment_intent_id) continue;
    expect((await stripe().paymentIntents.retrieve(p.stripe_payment_intent_id)).status).not.toBe("requires_action");
  }
  expect(rows.reduce((n, p) => n + Number(p.holds), 0)).toBe(0);
});

test("Pay pressed in time, bank approves after closing: registered at the old price, not refunded", async ({ page }, info) => {
  desktopOnly(info.project.name);
  test.setTimeout(120_000);
  const dialog = await openPaidCheckout(page, paid, "stageLate", PREVENTA);
  await fillCard(page, CARDS.threeDS);
  await payButton(dialog).click();
  await expect
    .poll(() => page.frames().some((f) => f.name() === "stripe-challenge-frame"), { timeout: 30_000 })
    .toBe(true);
  await closePreventa();
  await answer3DS(page, "complete");
  await expect(dialog.getByText("¡Estás inscrito!")).toBeVisible({ timeout: 45_000 });
  const regs = await registrationsFor(paid.athletes.stageLate.id, paid.eventId);
  expect(regs.map((r) => [r.status, r.event_category_id])).toEqual([["confirmed", preventa()]]);
  const [row] = (await pay("stageLate")).filter((p) => p.status === "succeeded");
  const charge = (await stripe().charges.list({ payment_intent: row.stripe_payment_intent_id! })).data[0];
  expect(charge.amount_refunded).toBe(0);
});

test("open checkout notices by itself that the stage ended", async ({ page }, info) => {
  desktopOnly(info.project.name);
  test.setTimeout(120_000);
  await preventaEnds(Date.now() + 40_000);
  const dialog = await openPaidCheckout(page, paid, "stageTimer", PREVENTA);
  await expect(dialog.getByTestId("stage-change")).toHaveCount(0);
  await expect(dialog.getByTestId("stage-change")).toBeVisible({ timeout: 60_000 });
  await expect(dialog.getByTestId("distance-confirm")).toContainText("Regular");
});

test("group order: the runner moves to the new price and the buyer accepts it", async ({ page }, info) => {
  desktopOnly(info.project.name);
  test.setTimeout(150_000);
  page.setDefaultTimeout(15_000);
  await signInAs(page, "athlete", paid.athletes.stageGroup.token);
  await page.goto(`/events/${paid.eventSlug}`);
  await page.getByRole("tab", { name: "Precios" }).click();
  await page.getByRole("button", { name: "Inscribir a mi familia / grupo" }).filter({ visible: true }).first().click();
  const dialog = page.getByRole("dialog");
  const includeMe = dialog.getByRole("checkbox", { name: "Incluirme en este pedido" });
  if (await includeMe.isChecked()) await includeMe.click();
  await dialog.getByRole("button", { name: "Una persona menos" }).click();
  await dialog.getByRole("button", { name: "Continuar", exact: true }).click();
  await dialog.locator("[id$='-first-name']").first().fill("Etapa");
  await dialog.locator("[id$='-last-name']").first().fill(`E2E${state.runId}`);
  await dialog.locator("[id$='-email']").first().fill(`e2e-${state.runId}-stage-group@test.local`);
  await dialog.locator("[id$='-dob']").first().click();
  await page.locator("select").filter({ visible: true }).last().selectOption("1990");
  await page.getByRole("gridcell").getByRole("button", { name: /\b15\b/ }).first().click();
  await dialog.getByRole("radio", { name: "Masculino" }).or(dialog.getByRole("button", { name: "Masculino", exact: true })).first().click();
  await dialog.getByRole("combobox").last().click();
  await page.getByRole("option", { name: /^10K · Preventa/ }).click();
  await dialog.getByRole("button", { name: "Continuar a preguntas" }).click();
  await expect(dialog.getByText("Talla de playera").first()).toBeVisible();
  await dialog.getByRole("combobox").last().click();
  await page.getByRole("option", { name: "M", exact: true }).click();
  await dialog.getByRole("button", { name: "Revisar pedido" }).click();
  await dialog.getByTestId("group-distance-confirm").getByRole("checkbox").click();
  await payButton(dialog).click(); // review → payment step
  await fillCard(page, CARDS.visa);
  await closePreventa();
  await payButton(dialog).click();

  const { notice } = await acceptNewPrice(page, "stage-change-group");
  await expect(notice).toContainText("Etapa");
  await expect(payButton(dialog)).toBeDisabled();
  await notice.getByRole("button", { name: "Aceptar el nuevo precio" }).click();
  await payButton(dialog).click();
  await fillCard(page, CARDS.visa);
  await payButton(dialog).click();
  await expect
    .poll(
      () =>
        queryRows("SELECT event_category_id AS c, status FROM registrations WHERE purchaser_athlete_id = ? AND event_id = ?", [
          paid.athletes.stageGroup.id,
          paid.eventId,
        ]),
      { timeout: 45_000 },
    )
    .toEqual([{ c: regular(), status: "confirmed" }]);
});

test("API: refusals name the new stage, keep earlier payments, and the hourly job retires unpaid ones", async ({ request }, info) => {
  desktopOnly(info.project.name);
  const headers = bearer("stageApi");
  const checkout = (key: string, who: "stageApi" | "stageVoucher" = "stageApi", paymentMethod = "card") =>
    request.post(api("checkout"), {
      headers: bearer(who),
      data: { categoryId: preventa(), fieldValues: { talla_playera: "M" }, idempotencyKey: `${state.runId}-${key}`, paymentMethod },
    });
  const body = await (await checkout("stage-api")).json();
  const uuid = body.paymentPublicUuid;
  expect((await request.post(api("checkout/pay-start"), { headers, data: { paymentPublicUuid: uuid } })).status()).toBe(200);
  // Someone else's payment can't be started.
  expect((await request.post(api("checkout/pay-start"), { headers: bearer("stageVoucher"), data: { paymentPublicUuid: uuid } })).status()).toBe(404);

  // A voucher issued in time (stays payable).
  const voucher = await (await checkout("stage-voucher", "stageVoucher", "oxxo")).json();
  await stripe().paymentIntents.confirm(piOf(voucher.clientSecret), {
    payment_method_data: { type: "oxxo", billing_details: { name: "E2E Oxxo", email: OXXO_EMAIL.never(`${state.runId}-stv`) } },
  });
  await request.post(api("checkout/async-issued"), { headers: bearer("stageVoucher"), data: { paymentPublicUuid: voucher.paymentPublicUuid } });

  await closePreventa();
  const closed = { code: "registration_closed", eventClosed: false, stageReplacements: { [preventa()]: regular() } };
  for (const [path, status, data] of [
    ["checkout/pay-start", 409, { paymentPublicUuid: uuid }],
    ["checkout/payment-method", 409, { paymentPublicUuid: uuid, paymentMethod: "oxxo" }],
    ["confirm", 409, { paymentPublicUuid: uuid, paymentMethodId: "pm_card_visa" }], // saved card
    ["resume", 410, { paymentPublicUuid: uuid }],
  ] as const) {
    const res = await request.post(api(path), { headers, data });
    expect(res.status(), `${path}: ${await res.text()}`).toBe(status);
    expect(await res.json(), path).toMatchObject(closed);
  }
  const piId = piOf(body.clientSecret);
  expect((await stripe().charges.list({ payment_intent: piId })).data).toHaveLength(0);

  // A refused new checkout leaves the earlier payment alone.
  const refused = await checkout("stage-api-2");
  expect(refused.status()).toBe(409);
  expect(await refused.json()).toMatchObject(closed);
  expect((await pay("stageApi"))[0].status).not.toBe("failed");
  expect((await stripe().paymentIntents.retrieve(piId)).status).toBe("requires_payment_method");

  // "Complete payment" disappears for the unpaid one and stays for the issued voucher.
  const pending = async (who: "stageApi" | "stageVoucher") =>
    (await (await request.get(`/api/athlete/pending-checkout?eventSlug=${paid.eventSlug}`, { headers: bearer(who) })).json()).pending;
  expect(await pending("stageApi")).toHaveLength(0);
  expect(await pending("stageVoucher")).toHaveLength(1);

  // Hourly job, limited to this event.
  const pool = mysql.createPool({
    host: process.env.DB_HOST, port: Number(process.env.DB_PORT), user: process.env.DB_USER,
    password: process.env.DB_PASSWORD, database: process.env.DB_NAME, timezone: "+00:00",
    ssl: { minVersion: "TLSv1.2", rejectUnauthorized: true },
  });
  try {
    const run = () => cancelClosedStagePayments({ pool, stripe: stripe(), eventId: paid.eventId });
    await run();
    // Pay was pressed minutes ago: it could still be at the bank, so it is left alone…
    expect((await stripe().paymentIntents.retrieve(piId)).status).toBe("requires_payment_method");
    // …and retired once that can't be true any more.
    await queryRows("UPDATE payments SET pay_started_at = NOW() - INTERVAL 2 HOUR WHERE public_uuid = ?", [uuid]);
    expect((await run()).canceled).toBeGreaterThanOrEqual(1);
  } finally {
    await pool.end();
  }
  expect((await stripe().paymentIntents.retrieve(piId)).status).toBe("canceled");
  const [row] = await queryRows("SELECT status, failure_code FROM payments WHERE public_uuid = ?", [uuid]);
  expect(row).toMatchObject({ status: "failed", failure_code: "stage_closed" });
  expect((await stripe().paymentIntents.retrieve(piOf(voucher.clientSecret))).status).toBe("requires_action");
  expect((await pay("stageVoucher"))[0].status).toBe("processing");
});
