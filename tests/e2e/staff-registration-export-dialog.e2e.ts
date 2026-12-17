/**
 * Export dialog must scroll on every viewport (regression: on phones the column list was clipped
 * and only "Todo" revealed the rest). The list is a native scroll container capped by the dialog.
 */
import { expect, test } from "@playwright/test";
import { loadState, signInAs } from "./support/state";

const state = loadState();

test("export dialog: the column list scrolls to its last option", async ({ page }) => {
  await signInAs(page, "organizer", state.tokens.organizer);
  await page.goto(`/staff/events/${state.eventId}/ops`);
  await page.getByRole("button", { name: /Exportar CSV|Export CSV/ }).first().click();

  const dialog = page.getByRole("dialog");
  const scroller = dialog.getByTestId("registration-export-scroll");
  await expect(scroller.getByRole("checkbox").first()).toBeVisible({ timeout: 20_000 });

  // The dialog fits the viewport…
  const viewport = page.viewportSize()!;
  const box = (await dialog.boundingBox())!;
  expect(box.height).toBeLessThanOrEqual(viewport.height);

  // …and the list really overflows and scrolls (wheel on desktop, touch-style scroll on mobile).
  const { scrollHeight, clientHeight } = await scroller.evaluate((el) => ({
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }));
  expect(scrollHeight).toBeGreaterThan(clientHeight);
  await scroller.hover();
  await page.mouse.wheel(0, 5000);
  await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);

  const last = scroller.getByRole("checkbox").last();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();

  // Footer stays reachable the whole time.
  await expect(dialog.getByRole("button", { name: /Descargar CSV|Download CSV/ })).toBeInViewport();
});
