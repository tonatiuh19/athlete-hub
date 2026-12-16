/**
 * Price display rule (desktop + mobile): event-facing surfaces show the TICKET (list) price plus
 * "+ comisión por servicio" (no amount, no total) on pass_through events; fees + total only in
 * checkout. Marketplace "Desde", sticky "Desde" and SEO offers agree; Vista previa = live page.
 *
 * Paid fixture (fee plan v2, pass_through): 10K Preventa $430 closed · Regular $550 open ·
 * Extemporánea $650 upcoming · 5K Regular $300 open · 5K Extemporánea $350 upcoming ·
 * Medalla virtual $900 · Experiencia VIP $12,000  →  Desde = $300.
 */
import fs from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { card, PRICE_SHOTS_DIR } from "./support/paid";
import { loadState, signInAs } from "./support/state";

const state = loadState();
const paid = state.paid;

fs.mkdirSync(PRICE_SHOTS_DIR, { recursive: true });

const FEE_NOTE = "+ comisión por servicio";

async function openPricing(page: Page, slug: string, title: string) {
  await page.goto(`/events/${slug}`);
  await expect(page.getByRole("heading", { name: title }).first()).toBeVisible();
  await page.getByRole("tab", { name: "Precios" }).click();
}

async function marketplaceFromPrice(request: APIRequestContext, eventId: number): Promise<number> {
  const res = await request.get(`/api/events?q=${encodeURIComponent(state.runId)}&limit=100`);
  expect(res.status()).toBe(200);
  const body = await res.json();
  const hit = (body.events as Array<Record<string, unknown>>).find((e) => Number(e.id) === eventId);
  expect(hit, "seeded event should be listed").toBeTruthy();
  return Number(hit!.from_price_cents);
}

test.describe("paid pass_through event page", () => {
  test.skip(!paid, "paid fixture disabled (E2E_SKIP_PAID=1)");

  test("card shows the $550 ticket price + fee note, never the fee-inclusive total", async ({ page }, info) => {
    await openPricing(page, paid!.eventSlug, paid!.eventTitle);
    const regular = card(page, "10K · Regular");
    const block = regular.getByTestId("category-price-block");
    await expect(block).toBeVisible();
    await expect(block.getByTestId("category-price")).toHaveText("$550 MXN");
    await expect(block.getByTestId("service-fee-note")).toHaveText(FEE_NOTE);
    // Only one amount in the price row; no "Inscripción: … · Comisión: …" line, no total.
    expect(((await block.textContent()) ?? "").match(/\$/g)).toHaveLength(1);
    await expect(regular).not.toContainText("Comisión:");
    await expect(regular).not.toContainText("Total");

    // Ladder chips: list prices (closed Preventa $430), future tier hidden.
    const tiers = regular.getByRole("list", { name: "Etapas de precio de 10K" }).getByRole("listitem");
    await expect(tiers.nth(0)).toContainText(/Preventa\s*\$430 MXN/);
    await expect(tiers.nth(1)).toContainText(/Regular\s*\$550 MXN/);
    await expect(tiers.nth(2)).not.toContainText("$");

    await regular.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${PRICE_SHOTS_DIR}/event-card-${info.project.name}.png` });
  });

  test("sticky 'Desde' = lowest on-sale ticket price ($300) + fee note, equal to marketplace", async ({ page, request }) => {
    await openPricing(page, paid!.eventSlug, paid!.eventTitle);
    const from = page.getByTestId("event-from-price").filter({ visible: true }).first();
    await expect(from).toHaveText("$300 MXN");
    await expect(from.locator("xpath=..").getByTestId("service-fee-note")).toBeVisible();
    // Marketplace SQL and the event page apply the same rule (tiers + closed stages).
    expect(await marketplaceFromPrice(request, paid!.eventId)).toBe(30000);
  });

  test("SEO offers list on-sale ticket prices only (no closed $430 / future $650 / totals)", async ({ page }) => {
    await page.goto(`/events/${paid!.eventSlug}`);
    await expect(page.getByRole("heading", { name: paid!.eventTitle }).first()).toBeVisible();
    const ld = (await page.locator('script[type="application/ld+json"]').allTextContents()).join("\n");
    expect(ld).toMatch(/"lowPrice":\s*"300\.00"/);
    expect(ld).toMatch(/"highPrice":\s*"12000\.00"/);
    expect(ld).not.toMatch(/"(price|lowPrice|highPrice)":\s*"(430|650|350)\.00"/);
    // Server-rendered head (crawlers) agrees with the SPA (dev serves the SPA shell, so ask the API).
    const res = await page.request.get(`/api/seo/meta?path=${encodeURIComponent(`/events/${paid!.eventSlug}`)}`);
    expect(res.status()).toBe(200);
    const head = String((await res.json()).head);
    expect(head).toMatch(/"lowPrice":\s*"300\.00"/);
    expect(head).not.toMatch(/"(price|lowPrice|highPrice)":\s*"(430|650|350)\.00"/);
  });
});

test.describe("free-stage event (legacy %, pass_through)", () => {
  test("marketplace 'Desde' equals the event page 'Desde'", async ({ page, request }) => {
    await openPricing(page, state.eventSlug, state.eventTitle);
    const from = page.getByTestId("event-from-price").filter({ visible: true }).first();
    const text = (await from.textContent()) ?? "";
    const cents = Math.round(Number(text.replace(/[^\d.]/g, "")) * 100);
    expect(await marketplaceFromPrice(request, state.eventId)).toBe(cents);
  });

  test("Vista previa renders the price block exactly like the live page", async ({ page }, info) => {
    await openPricing(page, state.eventSlug, state.eventTitle);
    const live = card(page, "10K · Regular").getByTestId("category-price-block");
    await expect(live.getByTestId("service-fee-note")).toHaveText(FEE_NOTE);
    const liveText = ((await live.innerText()) ?? "").replace(/\s+/g, " ").trim();
    expect(liveText).toContain("$550 MXN");

    await signInAs(page, "organizer", state.tokens.organizer);
    await page.goto(`/staff/events/${state.eventId}/edit?tab=categories`);
    await expect(page.getByText("Kids · Extemporánea").filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
    const expand = page.getByRole("button", { name: "Abrir vista completa" }).filter({ visible: true });
    if (await expand.count()) await expand.first().click();
    else await page.getByRole("button", { name: "Vista previa" }).filter({ visible: true }).first().click();
    const preview = page.getByRole("dialog");
    await expect(preview.getByText("10K · Regular", { exact: true })).toBeVisible({ timeout: 20_000 });
    const previewBlock = preview
      .locator("div")
      .filter({ has: page.getByText("10K · Regular", { exact: true }) })
      .filter({ has: page.getByTestId("category-price-block") })
      .last()
      .getByTestId("category-price-block");
    await expect(previewBlock).toBeVisible();
    expect(((await previewBlock.innerText()) ?? "").replace(/\s+/g, " ").trim()).toBe(liveText);
    await previewBlock.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${PRICE_SHOTS_DIR}/vista-previa-${info.project.name}.png` });
  });
});
