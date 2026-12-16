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

  test("closed and upcoming stages show a pill and cannot be bought; the open stage can", async ({ page }) => {
    await expect(card(page, "Kids · Preventa").getByText("Cerrada")).toBeVisible();
    await expect(card(page, "Kids · Preventa").getByRole("button", { name: "Inscribirme" })).toBeDisabled();

    await expect(card(page, "Kids · Extemporánea").getByText(/^Abre el /)).toBeVisible();
    await expect(card(page, "Kids · Extemporánea").getByRole("button", { name: "Inscribirme" })).toBeDisabled();

    await expect(card(page, "Kids · Regular").getByText(/Cerrada|Abre el/)).toHaveCount(0);
    await expect(card(page, "Kids · Regular").getByRole("button", { name: "Inscribirme" })).toBeEnabled();
  });

  test("paid stages keep their stage pill even while online payment is unavailable", async ({ page }) => {
    await expect(card(page, "10K · Preventa").getByText("Cerrada")).toBeVisible();
    await expect(card(page, "10K · Extemporánea").getByText(/^Abre el /)).toBeVisible();
    await expect(card(page, "10K · Regular").getByText(/Cerrada|Abre el/)).toHaveCount(0);
  });

  test("SEO offers do not advertise the closed $430 preventa", async ({ page }) => {
    const ld = await page.locator('script[type="application/ld+json"]').allTextContents();
    const offers = ld.join("\n");
    expect(offers).not.toMatch(/"price":\s*"?430(\.0+)?"?/);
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
  test("closed / upcoming stages are disabled options with their reason", async ({ page }) => {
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
    await expect(page.getByRole("option", { name: /Kids · Preventa/ })).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByRole("option", { name: /Kids · Extemporánea/ })).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByRole("option", { name: /Kids · Regular/ })).not.toHaveAttribute("aria-disabled", "true");
  });
});
