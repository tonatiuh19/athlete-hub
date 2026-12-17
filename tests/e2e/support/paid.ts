/**
 * Paid-checkout helpers for specs: wizard navigation, Stripe Payment Element iframes (card / OXXO /
 * 3DS / voucher lightbox), DB + Stripe polling. Stripe is always TEST mode (see ./stripe.ts).
 */
import { expect, type Frame, type Locator, type Page } from "@playwright/test";
import type { RowDataPacket } from "mysql2/promise";
import type Stripe from "stripe";
import type { E2EPaidState, PaidAthleteKey } from "./constants";
import { queryRows } from "./db";
import { signInAs } from "./state";
import { e2eStripe } from "./stripe";

export const CARDS = {
  visa: "4242424242424242",
  declined: "4000000000000002",
  threeDS: "4000002760003184",
} as const;

/**
 * OXXO test emails (Stripe docs): `…succeed_immediately@…` pays a few seconds after the voucher is
 * issued; `…expire_immediately@…` expires it right away (payment_intent.payment_failed /
 * canceled); `…fill_never@…` is never paid. Any other address pays after ~3 minutes, so never
 * use a plain one here. An OXXO PaymentIntent with an issued voucher cannot be canceled via API.
 */
export const OXXO_EMAIL = {
  paid: (tag: string) => `e2e-${tag}-succeed_immediately@test.local`,
  expired: (tag: string) => `e2e-${tag}-expire_immediately@test.local`,
  /** Voucher is never paid (stays requires_action until it expires in 3 days). */
  never: (tag: string) => `e2e-${tag}-fill_never@test.local`,
};

let stripeClient: Stripe | null = null;
export function stripe(): Stripe {
  stripeClient ??= e2eStripe();
  return stripeClient;
}

export function card(page: Page, name: string): Locator {
  return page
    .locator("div.rounded-xl")
    .filter({ has: page.getByRole("heading", { name, exact: true }) })
    .last();
}

/** Signs in a paid athlete and opens the wizard up to the payment step of `categoryName`. */
export async function openPaidCheckout(
  page: Page,
  paid: E2EPaidState,
  athlete: PaidAthleteKey,
  categoryName: string,
): Promise<Locator> {
  await signInAs(page, "athlete", paid.athletes[athlete].token);
  await page.goto(`/events/${paid.eventSlug}`);
  await expect(page.getByRole("heading", { name: paid.eventTitle }).first()).toBeVisible();
  await page.getByRole("tab", { name: "Precios" }).click();
  await card(page, categoryName).getByRole("button", { name: "Inscribirme" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Talla de playera").first()).toBeVisible({ timeout: 20_000 });
  await dialog.getByRole("combobox").first().click();
  await page.getByRole("option", { name: "M", exact: true }).click();
  const next = dialog.getByRole("button", { name: /^(Continuar|Siguiente)/ });
  // The paid fixture has two distances (10K / 5K): payment stays locked until the athlete
  // confirms the distance. Asserted (not optional) so the guard can't silently disappear.
  const distanceConfirm = dialog.getByTestId("distance-confirm");
  await expect(distanceConfirm).toBeVisible();
  await expect(next.last()).toBeDisabled();
  await distanceConfirm.getByRole("checkbox").click();
  if (await next.count()) await next.last().click();
  await expect(dialog.getByRole("button", { name: /^Pagar / })).toBeVisible({ timeout: 30_000 });
  return dialog;
}

/** Stripe renders the Payment Element in one of several `__privateStripeFrame*` iframes. */
export async function stripeFrameWith(page: Page, selector: string, timeoutMs = 30_000): Promise<Frame> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    for (const f of page.frames()) {
      if (!/js\.stripe\.com|stripe\.com/.test(f.url())) continue;
      if (await f.locator(selector).count().catch(() => 0)) return f;
    }
    await page.waitForTimeout(250);
  }
  throw new Error(`No Stripe iframe contains ${selector}`);
}

export async function fillCard(page: Page, number: string) {
  const f = await stripeFrameWith(page, 'input[name="number"]');
  await f.locator('input[name="number"]').fill(number);
  await f.locator('input[name="expiry"]').fill("12 / 34");
  await f.locator('input[name="cvc"]').fill("123");
}

export async function fillOxxo(page: Page, email: string) {
  const f = await stripeFrameWith(page, 'input[name="email"]');
  await f.locator('input[name="name"]').fill("E2E Oxxo Atleta");
  await f.locator('input[name="email"]').fill(email);
}

/** The "Pagar $X" button (amount = fee-inclusive total the athlete sees). */
export function payButton(dialog: Locator): Locator {
  return dialog.getByRole("button", { name: /^Pagar / });
}

/** "$613.01 MXN" / "$616 MXN" → cents. */
export function parseMxnCents(label: string): number {
  const m = label.replace(/,/g, "").match(/\$\s*([\d]+(?:\.\d{1,2})?)/);
  if (!m) throw new Error(`No MXN amount in "${label}"`);
  return Math.round(Number(m[1]) * 100);
}

/** Total on the Pay button (it stays disabled until the Payment Element is complete). */
export async function shownTotalCents(dialog: Locator): Promise<number> {
  await expect(payButton(dialog)).toHaveText(/\$\s*[\d,]+/, { timeout: 30_000 });
  return parseMxnCents((await payButton(dialog).textContent()) ?? "");
}

/** Click COMPLETE / FAIL on Stripe's test 3DS2 challenge page (nested `stripe-challenge-frame`). */
export async function answer3DS(page: Page, outcome: "complete" | "fail" = "complete") {
  const name = outcome === "complete" ? /^complete$/i : /^fail$/i;
  const deadline = Date.now() + 45_000;
  let clicked = false;
  while (Date.now() < deadline) {
    const ch = page.frames().find((fr) => fr.name() === "stripe-challenge-frame" && !fr.isDetached());
    if (!ch) {
      if (clicked) return; // challenge closed after our answer
    } else {
      const btn = ch.getByRole("button", { name });
      if (await btn.isVisible().catch(() => false)) {
        // The challenge animates in; an early click is swallowed, so retry until it closes.
        await page.waitForTimeout(clicked ? 1_500 : 800);
        await btn.click({ timeout: 5_000 }).catch(() => undefined);
        clicked = true;
      }
    }
    await page.waitForTimeout(300);
  }
  throw new Error(`3DS challenge did not ${clicked ? "close" : "appear"}`);
}

/**
 * A recoverable payment error is visible: the app's inline alert, or Stripe's own field error
 * inside the Payment Element (after a decline Stripe marks the card field invalid itself).
 */
export async function expectPaymentError(page: Page, dialog: Locator, pattern = /rechaz|declin|autentic|no se pudo|fall/i) {
  await expect
    .poll(
      async () => {
        if (await dialog.getByRole("alert").isVisible().catch(() => false)) return true;
        for (const f of page.frames()) {
          if (!/js\.stripe\.com/.test(f.url())) continue;
          if (await f.getByText(pattern).first().isVisible().catch(() => false)) return true;
        }
        return false;
      },
      { timeout: 30_000, message: "payment error shown" },
    )
    .toBe(true);
}

/** Close the hosted OXXO voucher lightbox Stripe.js opens after confirmPayment. */
export async function closeOxxoVoucher(page: Page): Promise<{ amountText: string }> {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const vf = page.frames().find((fr) => /oxxo\/voucher/.test(fr.url()));
    if (vf && (await vf.getByRole("button", { name: "Cerrar" }).count().catch(() => 0))) {
      const amountText = await vf.locator("body").innerText();
      await vf.getByRole("button", { name: "Cerrar" }).click();
      return { amountText };
    }
    await page.waitForTimeout(250);
  }
  throw new Error("OXXO voucher lightbox did not appear");
}

export async function poll<T>(
  fn: () => Promise<T>,
  ok: (v: T) => boolean,
  { timeoutMs = 60_000, intervalMs = 1_000, what = "condition" } = {},
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last: T = await fn();
  while (!ok(last)) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}: ${JSON.stringify(last)}`);
    await new Promise((r) => setTimeout(r, intervalMs));
    last = await fn();
  }
  return last;
}

export interface PaymentRow extends RowDataPacket {
  id: number;
  public_uuid: string;
  status: string;
  amount_cents: number;
  registration_amount_cents: number;
  service_fee_cents: number;
  payment_method_type: string | null;
  registration_id: number | null;
  stripe_payment_intent_id: string | null;
  holds: number;
}

export async function paymentsFor(athleteId: number, eventId: number): Promise<PaymentRow[]> {
  return queryRows<PaymentRow>(
    `SELECT p.id, p.public_uuid, p.status, p.amount_cents, p.registration_amount_cents, p.service_fee_cents,
            p.payment_method_type, p.registration_id, p.stripe_payment_intent_id,
            (SELECT COUNT(*) FROM payment_capacity_holds h WHERE h.payment_id = p.id) AS holds
       FROM payments p WHERE p.athlete_id = ? AND p.event_id = ? ORDER BY p.id`,
    [athleteId, eventId],
  );
}

export interface RegistrationRow extends RowDataPacket {
  id: number;
  status: string;
  event_category_id: number;
  athlete_id: number;
  price_cents: number;
  total_cents: number;
  payment_id: number | null;
}

export async function registrationsFor(athleteId: number, eventId: number): Promise<RegistrationRow[]> {
  return queryRows<RegistrationRow>(
    `SELECT id, status, event_category_id, athlete_id, price_cents, total_cents, payment_id
       FROM registrations WHERE athlete_id = ? AND event_id = ? AND deleted_at IS NULL`,
    [athleteId, eventId],
  );
}

/** Asserts the Connect wiring of a PaymentIntent for the active rail. */
export function expectConnectWiring(pi: Stripe.PaymentIntent, paid: E2EPaidState, serviceFeeCents: number) {
  if (paid.rail === "destination") {
    const dest = pi.transfer_data?.destination;
    expect(typeof dest === "string" ? dest : dest?.id).toBe(paid.stripeAccountId);
    expect(pi.application_fee_amount).toBe(serviceFeeCents);
  } else {
    // Manual SPEI payout rail: platform charge, organizer is paid out of band.
    expect(pi.transfer_data ?? null).toBeNull();
    expect(pi.application_fee_amount ?? null).toBeNull();
  }
}

/**
 * Proves the `stripe listen` → /api/webhooks/stripe path: the Stripe event for this PaymentIntent
 * is stored and processed by the app (signature verified with the CLI secret).
 */
export async function waitWebhookProcessed(
  paymentIntentId: string,
  type: string,
  timeoutMs = 60_000,
): Promise<string> {
  const ev = await poll(
    async () =>
      (await stripe().events.list({ type, limit: 30 })).data.find(
        (e) => (e.data.object as { id?: string }).id === paymentIntentId,
      ) ?? null,
    (e) => e !== null,
    { timeoutMs, what: `${type} for ${paymentIntentId}` },
  );
  await poll(
    () => queryRows<RowDataPacket>("SELECT status FROM stripe_webhook_events WHERE stripe_event_id = ?", [ev!.id]),
    (rows) => rows[0]?.status === "processed",
    { timeoutMs, what: `webhook ${ev!.id} processed` },
  );
  return ev!.id;
}

/** Pay a PaymentIntent server-side with a Stripe test PaymentMethod (API-level scenarios). */
export async function payIntent(piId: string, paymentMethod = "pm_card_visa") {
  return stripe().paymentIntents.confirm(piId, { payment_method: paymentMethod });
}

/** Directory for price-display screenshots (set E2E_PRICE_SHOTS_DIR to keep them). */
export const PRICE_SHOTS_DIR = process.env.E2E_PRICE_SHOTS_DIR ?? "test-results/prices";

/**
 * Checkout breakdown (ticket → Triboo fee → processing (method) → discount → "Total a pagar"):
 * rows sum to the total row, which equals `expectedTotal`. Returns the visible breakdown.
 */
export async function expectCheckoutBreakdown(
  dialog: Locator,
  expectedTotal: number,
  method: "tarjeta" | "OXXO",
): Promise<Locator> {
  const bd = dialog.getByTestId("checkout-breakdown").filter({ visible: true }).first();
  await expect(bd).toBeVisible();
  await expect(bd.getByTestId("checkout-line-ticket")).toContainText("Precio del boleto");
  await expect(bd.getByTestId("checkout-line-triboo_fee")).toContainText("Cargo por servicio Triboo");
  await expect(bd.getByTestId("checkout-line-processing_fee")).toContainText(`Procesamiento de pago (${method})`);
  await expect(bd.getByTestId("checkout-line-total")).toContainText("Total a pagar");
  await expect(bd.getByTestId("checkout-line-total")).toHaveAttribute("data-cents", String(expectedTotal));
  const parts = await bd
    .locator('[data-testid^="checkout-line-"]:not([data-testid="checkout-line-total"])')
    .evaluateAll((els) => els.map((e) => Number(e.getAttribute("data-cents"))));
  expect(parts.reduce((a, b) => a + b, 0)).toBe(expectedTotal);
  return bd;
}
