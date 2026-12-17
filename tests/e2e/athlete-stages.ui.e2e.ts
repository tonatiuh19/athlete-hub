/**
 * Athlete UI E2E (desktop + mobile): price-stage categories on the public event page.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { loadState, signInAs } from "./support/state";

const state = loadState();

function card(page: Page, name: string): Locator {
  return page
    .locator("div.rounded-xl")
    .filter({ has: page.getByRole("heading", { name, exact: true }) })
    .last();
}

test.describe("public event page · price stages", () => {
  test.beforeEach(async ({ page }, info) => {
    // One athlete per project so desktop and mobile can both complete a registration.
    await signInAs(page, "athlete", info.project.name === "mobile" ? state.tokens.athleteUiMobile : state.tokens.athleteUi);
    await page.goto(`/events/${state.eventSlug}`);
    await expect(page.getByRole("heading", { name: state.eventTitle }).first()).toBeVisible();
    await page.getByRole("tab", { name: "Precios" }).click();
  });

  test("festival tiers: one card per price group, showing only the current tier", async ({ page }) => {
    // Hidden tiers have no card of their own.
    for (const hidden of ["Kids · Preventa", "Kids · Extemporánea", "10K · Preventa", "10K · Extemporánea"]) {
      await expect(page.getByRole("heading", { name: hidden, exact: true })).toHaveCount(0);
    }
    const kids = card(page, "Kids · Regular");
    await expect(kids.getByRole("button", { name: "Inscribirme" })).toBeEnabled();

    // Ladder: past tier struck, current tier marked, future tier locked with its price hidden.
    const ladder = kids.getByRole("list", { name: "Etapas de precio de Kids" });
    await expect(ladder.getByRole("listitem")).toHaveCount(3);
    await expect(ladder.locator('[aria-current="step"]')).toContainText("Regular");
    await expect(ladder.getByRole("listitem").nth(0)).toContainText("Preventa");
    await expect(ladder.getByRole("listitem").nth(2)).toContainText("Pronto");
    await expect(kids.getByRole("timer")).toContainText(/Sube de precio en \d+d \d{2}h/);
  });

  test("paid tier group keeps future prices hidden", async ({ page }) => {
    const tenK = card(page, "10K · Regular");
    const tiers = tenK.getByRole("list", { name: "Etapas de precio de 10K" }).getByRole("listitem");
    // Past tier keeps its TICKET (list) price, struck through; the future tier shows no amount.
    await expect(tiers.nth(0)).toContainText(/Preventa\s*\$430 MXN/);
    await expect(tiers.nth(1)).toContainText(/Regular\s*\$550 MXN/);
    await expect(tiers.nth(2)).toHaveText(/^Extemporánea\s*Pronto/);
    await expect(tiers.nth(2)).not.toContainText("$");
  });

  test("standalone (ungrouped) tickets render exactly as before — no ladder", async ({ page }) => {
    const medal = card(page, "Medalla virtual");
    await expect(medal).toBeVisible();
    await expect(medal.getByRole("list")).toHaveCount(0);
    await expect(medal.getByRole("timer")).toHaveCount(0);
  });

  test("SEO offers advertise neither the closed $430 preventa nor the hidden $650 tier", async ({ page }) => {
    const ld = await page.locator('script[type="application/ld+json"]').allTextContents();
    const offers = ld.join("\n");
    expect(offers).not.toMatch(/"price":\s*"?430(\.0+)?"?/);
    expect(offers).not.toMatch(/"price":\s*"?650(\.0+)?"?/);
  });

  test("full browser registration in the open free stage with the required shirt size", async ({ page }) => {
    // Regression: confirm used to race a stray resume + re-checkout on the same key (500).
    const calls: string[] = [];
    page.on("response", (r) => {
      const m = r.url().match(/\/register\/(checkout|confirm|resume)$/);
      if (m && r.request().method() === "POST") calls.push(`${m[1]}:${r.status()}`);
    });
    await card(page, "Kids · Regular").getByRole("button", { name: "Inscribirme" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    const shirt = dialog.getByText("Talla de playera").first();
    await expect(shirt).toBeVisible({ timeout: 20_000 });
    // Select (Radix combobox or native select) — pick "M".
    const combo = dialog.getByRole("combobox").first();
    if (await combo.count()) {
      await combo.click();
      await page.getByRole("option", { name: "M", exact: true }).click();
    } else {
      await dialog.locator("select").first().selectOption("M");
    }

    // Fields step → checkout step ("Confirma tu inscripción gratuita") → result.
    // Multi-distance events require confirming the distance before continuing.
    const distanceConfirm = dialog.getByTestId("distance-confirm");
    if (await distanceConfirm.count()) await distanceConfirm.getByRole("checkbox").click();
    const next = dialog.getByRole("button", { name: /^(Continuar|Siguiente)/ });
    if (await next.count()) await next.last().click();
    await expect(dialog.getByRole("heading", { name: "Confirma tu inscripción gratuita" })).toBeVisible({ timeout: 20_000 });
    await dialog.getByRole("button", { name: "Confirmar inscripción" }).click();
    await expect(dialog.getByText("¡Estás inscrito!")).toBeVisible({ timeout: 30_000 });
    await expect(dialog.getByText("Kids · Regular").first()).toBeVisible();
    await page.waitForTimeout(1_000);
    expect(calls).toEqual(["checkout:200", "confirm:200"]);
  });
});

test.describe("already registered", () => {
  // Runs after the full browser registration above (same file, one worker): this project's
  // athlete already holds Kids · Regular.
  test("re-opening a free stage shows a neutral 'already in' screen, not a payment failure", async ({ page }, info) => {
    await signInAs(page, "athlete", info.project.name === "mobile" ? state.tokens.athleteUiMobile : state.tokens.athleteUi);
    await page.goto(`/events/${state.eventSlug}`);
    await page.getByRole("tab", { name: "Precios" }).click();
    const btn = card(page, "Kids · Regular").getByRole("button", { name: "Inscribirme" });
    await btn.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    const combo = dialog.getByRole("combobox").first();
    if (await combo.count()) {
      await combo.click();
      await page.getByRole("option", { name: "M", exact: true }).click();
    }
    // Multi-distance events require confirming the distance before continuing.
    const distanceConfirm = dialog.getByTestId("distance-confirm");
    if (await distanceConfirm.count()) await distanceConfirm.getByRole("checkbox").click();
    const next = dialog.getByRole("button", { name: /^(Continuar|Siguiente)/ });
    if (await next.count()) await next.last().click();
    const confirm = dialog.getByRole("button", { name: "Confirmar inscripción" });
    if (await confirm.isVisible({ timeout: 15_000 }).catch(() => false)) await confirm.click();

    await expect(dialog.getByText("Ya estás inscrito")).toBeVisible({ timeout: 30_000 });
    await expect(dialog.getByRole("button", { name: "Mis inscripciones" })).toBeVisible();
    await expect(dialog.getByText("Pago fallido")).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Reintentar" })).toHaveCount(0);
  });
});

test.describe("group registration picker", () => {
  test("offers only the current tier of each price group (plus standalone tickets)", async ({ page }) => {
    await signInAs(page, "athlete", state.tokens.athlete);
    await page.goto(`/events/${state.eventSlug}`);
    // Mobile: the group entry point lives only in the Precios tab (desktop also has it in the sidebar).
    await page.getByRole("tab", { name: "Precios" }).click();
    await page.getByRole("button", { name: "Inscribir a mi familia / grupo" }).filter({ visible: true }).first().click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    // Walk forward until the participant step exposes the category picker.
    for (let i = 0; i < 4 && !(await dialog.getByRole("combobox").count()); i++) {
      const next = dialog.getByRole("button", { name: /Continuar|Siguiente/ }).last();
      if (!(await next.isVisible())) break;
      await next.click();
    }
    const picker = dialog.getByRole("combobox").first();
    await picker.click();
    await expect(page.getByRole("option", { name: /Kids · Regular/ })).not.toHaveAttribute("aria-disabled", "true");
    // (Paid tickets are hidden here while online payments are unavailable — existing behavior.)
    await expect(page.getByRole("option", { name: /Preventa|Extemporánea/ })).toHaveCount(0);
  });
});
