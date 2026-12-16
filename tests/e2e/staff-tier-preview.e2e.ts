/**
 * Staff E2E (desktop + mobile): festival price tiers from the organizer's side —
 * "Vista previa" guide (timeline, issues, time travel, show-all) and the "Grupo de precio" field.
 */
import { expect, test, type Page } from "@playwright/test";
import { loadState, signInAs } from "./support/state";

const state = loadState();

async function openEditor(page: Page) {
  await signInAs(page, "organizer", state.tokens.organizer);
  await page.goto(`/staff/events/${state.eventId}/edit?tab=categories`);
  await expect(page.getByText("Kids · Extemporánea").filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
}

test("Vista previa guides the organizer: timeline, no gaps, time travel and show-all", async ({ page }) => {
  await openEditor(page);
  // Open the full preview dialog (tap the live preview; header button as fallback).
  const expand = page.getByRole("button", { name: "Abrir vista completa" }).filter({ visible: true });
  if (await expand.count()) await expand.first().click();
  else await page.getByRole("button", { name: "Vista previa" }).filter({ visible: true }).first().click();
  const preview = page.getByRole("dialog");
  await expect(preview.getByText("Vista de organizador · etapas de precio")).toBeVisible({ timeout: 20_000 });
  await expect(preview.getByText("Las etapas van una tras otra: sin huecos ni traslapes.")).toBeVisible();

  // Today: athletes see the Regular tier of each group + the standalone ticket.
  await expect(preview.getByText("Kids · Regular", { exact: true })).toBeVisible();
  await expect(preview.getByText("Medalla virtual", { exact: true })).toBeVisible();
  await expect(preview.getByText("Kids · Extemporánea", { exact: true })).toHaveCount(0);

  // Time travel to the late tier: the cards switch to Extemporánea.
  await preview.getByRole("button", { name: /^Extemporánea · / }).click();
  await expect(preview.getByText("Kids · Extemporánea", { exact: true })).toBeVisible();
  await expect(preview.getByText("Kids · Regular", { exact: true })).toHaveCount(0);

  // Back to today, then reveal every tier (staff only).
  await preview.getByRole("button", { name: "Hoy", exact: true }).click();
  await preview.getByRole("switch").click();
  for (const name of ["Kids · Preventa", "Kids · Regular", "Kids · Extemporánea", "10K · Preventa"]) {
    await expect(preview.getByText(name, { exact: true })).toBeVisible();
  }
});

test("new ticket type: price group is offered as a one-tap suggestion, never applied silently", async ({ page }) => {
  await openEditor(page);
  const name = page.locator("#cat-new-name");
  const group = page.locator("#cat-new-price-group");
  await name.fill("5K · Preventa");
  // Not auto-filled (e.g. "10K · Varonil" / "10K · Femenil" must not become one ladder by accident).
  await expect(group).toHaveValue("");
  const chip = page.getByRole("button", { name: "Agrupar como etapa de «5K»" });
  await expect(chip).toBeVisible();
  await chip.click();
  await expect(group).toHaveValue("5K");
  await expect(chip).toHaveCount(0);
  // Standalone names offer nothing.
  await group.fill("");
  await name.fill("Medalla finisher");
  await expect(page.getByRole("button", { name: /^Agrupar como etapa/ })).toHaveCount(0);
});
