/**
 * Distance selection UI E2E (desktop + mobile), on the FREE distance fixture (seedDistance):
 *   multi:  21K (Preventa closed / Regular open) · 10K · 3K · 5K sold out · 42K not open yet
 *   single: 10K (Preventa closed / Regular open)
 * Single checkout: "Elige tu distancia" drawer (nothing preselected) → wizard → distance-confirm.
 * Group checkout: per-line distance badges + one required confirmation.
 * Each project uses its own athletes (state.distance.athletes[project]).
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import type { RowDataPacket } from "mysql2/promise";
import { queryRows } from "./support/db";
import { loadState, signInAs } from "./support/state";

const state = loadState();
const fixture = state.distance;

function athletesFor(project: string) {
  return fixture!.athletes[project === "mobile" ? "mobile" : "desktop"];
}

/** Sticky CTA: mobile bottom bar (lg:hidden) or the desktop sidebar card. */
function stickyRegister(page: Page): Locator {
  return page.getByRole("button", { name: "Inscribirme", exact: true }).filter({ visible: true }).first();
}

async function openEvent(page: Page, slug: string, title: string) {
  await page.goto(`/events/${slug}`);
  await expect(page.getByRole("heading", { name: title }).first()).toBeVisible();
}

function option(picker: Locator, distance: string): Locator {
  return picker.getByRole("listitem").filter({ hasText: new RegExp(`^\\s*${distance}`) }).getByRole("button");
}

async function confirmedRegistrations(eventId: number, athleteIds: number[]) {
  return queryRows<RowDataPacket>(
    `SELECT athlete_id, event_category_id FROM registrations
      WHERE event_id = ? AND athlete_id IN (?) AND status = 'confirmed' ORDER BY athlete_id`,
    [eventId, athleteIds],
  );
}

test.skip(!fixture, "state has no distance fixture (seed older than distance-selection)");

test.describe.serial("single checkout · Elige tu distancia", () => {
  test.beforeEach(async ({ page }, info) => {
    await signInAs(page, "athlete", athletesFor(info.project.name).single.token);
  });

  test("sticky CTA opens the picker with nothing preselected; one option per distance", async ({ page }) => {
    await openEvent(page, fixture!.multi.eventSlug, fixture!.multi.eventTitle);
    await expect(page.getByTestId("distance-picker")).toHaveCount(0);
    await stickyRegister(page).click();
    const picker = page.getByTestId("distance-picker");
    await expect(picker).toBeVisible();
    await expect(page.getByText("Elige tu distancia")).toBeVisible();
    // Price groups collapse to their current stage: 21K · Regular, 10K, 3K, 5K, 42K.
    await expect(picker.getByRole("listitem")).toHaveCount(5);
    const tw = option(picker, "21K");
    await expect(tw).toContainText("Regular");
    await expect(tw).toContainText(/Gratis|\$0/);
    await expect(tw).not.toContainText("Preventa");
    // Nothing preselected: no wizard, no pressed / checked option.
    await expect(page.getByTestId("distance-confirm")).toHaveCount(0);
    await expect(picker.locator('[aria-pressed="true"], [aria-checked="true"], [aria-selected="true"]')).toHaveCount(0);
    await expect(option(picker, "10K")).toBeEnabled();
    await expect(option(picker, "3K")).toBeEnabled();

    await tw.click();
    const confirm = page.getByRole("dialog").getByTestId("distance-confirm");
    await expect(confirm).toBeVisible({ timeout: 20_000 });
    await expect(confirm).toContainText("21K");
    await expect(confirm).toContainText("Regular");
  });

  test("sold-out and not-yet-open distances are disabled", async ({ page }) => {
    await openEvent(page, fixture!.multi.eventSlug, fixture!.multi.eventTitle);
    await stickyRegister(page).click();
    const picker = page.getByTestId("distance-picker");
    await expect(option(picker, "5K")).toBeDisabled();
    await expect(option(picker, "5K")).toContainText("Agotado");
    await expect(option(picker, "42K")).toBeDisabled();
    await expect(option(picker, "42K")).toContainText("Cerrada");
  });

  test("'Cambiar' reopens the picker; a new distance resets the confirmation", async ({ page }) => {
    await openEvent(page, fixture!.multi.eventSlug, fixture!.multi.eventTitle);
    await stickyRegister(page).click();
    await option(page.getByTestId("distance-picker"), "10K").click();
    const dialog = page.getByRole("dialog");
    let confirm = dialog.getByTestId("distance-confirm");
    await expect(confirm).toContainText("10K", { timeout: 20_000 });
    await confirm.getByRole("checkbox").click();
    await expect(confirm.getByRole("checkbox")).toBeChecked();

    await confirm.getByRole("button", { name: "Cambiar" }).click();
    await expect(page.getByTestId("distance-confirm")).toHaveCount(0);
    const picker = page.getByTestId("distance-picker");
    await expect(picker).toBeVisible();
    await option(picker, "3K").click();
    confirm = page.getByRole("dialog").getByTestId("distance-confirm");
    await expect(confirm).toContainText("3K", { timeout: 20_000 });
    await expect(confirm).not.toContainText("10K");
    await expect(confirm.getByRole("checkbox")).not.toBeChecked();
    await expect(page.getByRole("dialog").getByRole("button", { name: "Continuar al pago" })).toBeDisabled();
  });

  test("confirmation gates 'Continuar al pago' and the RIGHT category is registered", async ({ page }, info) => {
    const athlete = athletesFor(info.project.name).single;
    await openEvent(page, fixture!.multi.eventSlug, fixture!.multi.eventTitle);
    await stickyRegister(page).click();
    await option(page.getByTestId("distance-picker"), "21K").click();
    const dialog = page.getByRole("dialog");
    const confirm = dialog.getByTestId("distance-confirm");
    await expect(confirm).toContainText("21K", { timeout: 20_000 });
    const next = dialog.getByRole("button", { name: "Continuar al pago" });
    await expect(next).toBeDisabled();
    await confirm.getByRole("checkbox").click();
    await expect(next).toBeEnabled();
    await next.click();

    await expect(dialog.getByRole("heading", { name: "Confirma tu inscripción gratuita" })).toBeVisible({ timeout: 20_000 });
    await dialog.getByRole("button", { name: "Confirmar inscripción" }).click();
    await expect(dialog.getByText("¡Estás inscrito!")).toBeVisible({ timeout: 30_000 });

    const regs = await confirmedRegistrations(fixture!.multi.eventId, [athlete.id]);
    expect(regs).toHaveLength(1);
    expect(Number(regs[0].event_category_id)).toBe(fixture!.multi.categoryIds["21K · Regular"]);
  });

  test("single-distance event: no picker, CTA goes to pricing, no distance-confirm", async ({ page }) => {
    await openEvent(page, fixture!.single.eventSlug, fixture!.single.eventTitle);
    await stickyRegister(page).click();
    await expect(page.getByTestId("distance-picker")).toHaveCount(0);
    await expect(page.locator("#event-pricing")).toBeInViewport({ timeout: 10_000 });
    await expect(page.getByRole("tab", { name: "Precios" })).toHaveAttribute("aria-selected", "true");

    // Register from the pricing card: the checkout has no distance confirmation.
    await page
      .locator("#event-pricing")
      .getByRole("button", { name: "Inscribirme", exact: true })
      .first()
      .click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("button", { name: "Continuar al pago" })).toBeEnabled({ timeout: 20_000 });
    await expect(dialog.getByTestId("distance-confirm")).toHaveCount(0);
  });
});

/** Group wizard helpers. */
async function openGroupWizard(page: Page, slug: string, title: string) {
  await openEvent(page, slug, title);
  // Mobile: the group entry point lives only in the Precios tab (desktop also has it in the sidebar).
  await page.getByRole("tab", { name: "Precios" }).click();
  await page.getByRole("button", { name: "Inscribir a mi familia / grupo" }).filter({ visible: true }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  // Quantity step (2 people, me included by default).
  await dialog.getByRole("button", { name: "Continuar", exact: true }).click();
  return dialog;
}

async function pickCategory(page: Page, dialog: Locator, name: RegExp) {
  await dialog.getByRole("combobox").last().click();
  await page.getByRole("option", { name }).click();
}

async function fillParticipants(page: Page, dialog: Locator, friendEmail: string, selfCat: RegExp, friendCat: RegExp) {
  await pickCategory(page, dialog, selfCat);
  await dialog.getByRole("button", { name: "Siguiente participante" }).click();
  await dialog.getByRole("radio", { name: "Tiene cuenta" }).or(dialog.getByRole("button", { name: "Tiene cuenta" })).first().click();
  await dialog.locator('input[type="email"]').fill(friendEmail);
  await pickCategory(page, dialog, friendCat);
  await dialog.getByRole("button", { name: "Revisar pedido" }).click();
}

test.describe.serial("group wizard · per-line distances", () => {
  test.beforeEach(async ({ page }, info) => {
    await signInAs(page, "athlete", athletesFor(info.project.name).buyer.token);
  });

  test("single-distance event: no group distance confirmation, continue enabled", async ({ page }, info) => {
    const { friend } = athletesFor(info.project.name);
    const dialog = await openGroupWizard(page, fixture!.single.eventSlug, fixture!.single.eventTitle);
    await fillParticipants(page, dialog, friend.email, /^10K · Regular/, /^10K · Regular/);
    await expect(dialog.getByTestId("group-line-distance")).toHaveCount(2);
    await expect(dialog.getByTestId("group-distance-confirm")).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Continuar", exact: true })).toBeEnabled();
  });

  test("badges per line, required confirmation, reset on edit, right categories registered", async ({ page }, info) => {
    const { buyer, friend } = athletesFor(info.project.name);
    const dialog = await openGroupWizard(page, fixture!.multi.eventSlug, fixture!.multi.eventTitle);
    await fillParticipants(page, dialog, friend.email, /^21K · Regular/, /^10K/);

    const badges = dialog.getByTestId("group-line-distance");
    await expect(badges).toHaveText(["21K", "10K"]);
    const confirm = dialog.getByTestId("group-distance-confirm");
    const pay = dialog.getByRole("button", { name: "Continuar", exact: true });
    await expect(confirm).toBeVisible();
    await expect(pay).toBeDisabled();
    await confirm.getByRole("checkbox").click();
    await expect(pay).toBeEnabled();

    // Edit the friend → change distance → back on review: confirmation cleared.
    await dialog.getByRole("button", { name: /^Editar a / }).click();
    await pickCategory(page, dialog, /^3K/);
    await dialog.getByRole("button", { name: "Revisar pedido" }).click();
    await expect(badges).toHaveText(["21K", "3K"]);
    await expect(confirm.getByRole("checkbox")).not.toBeChecked();
    await expect(pay).toBeDisabled();

    await confirm.getByRole("checkbox").click();
    await expect(pay).toBeEnabled();
    await pay.click();
    await dialog.getByRole("button", { name: "Confirmar inscripción" }).click();
    await expect(dialog.getByText("¡Inscripción grupal confirmada!")).toBeVisible({ timeout: 30_000 });

    const regs = await confirmedRegistrations(fixture!.multi.eventId, [buyer.id, friend.id]);
    const byAthlete = Object.fromEntries(regs.map((r) => [Number(r.athlete_id), Number(r.event_category_id)]));
    expect(byAthlete).toEqual({
      [buyer.id]: fixture!.multi.categoryIds["21K · Regular"],
      [friend.id]: fixture!.multi.categoryIds["3K"],
    });
  });
});
