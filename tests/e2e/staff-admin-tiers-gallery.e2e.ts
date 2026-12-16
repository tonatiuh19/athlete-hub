/**
 * E2E (desktop + mobile): event gallery in every preview surface, and the admin side of
 * festival price tiers (editor, preview guide, API normalisation, cross-role edits).
 */
import { expect, test, type Page } from "@playwright/test";
import { loadState, signInAs } from "./support/state";
import { closeDb, queryRows } from "./support/db";

const state = loadState();
const GALLERY_SRC = /event_image_event_3046267_media_\d/;

async function openEditorAs(page: Page, realm: "admin" | "organizer") {
  const token = realm === "admin" ? state.tokens.admin : state.tokens.organizer;
  test.skip(!token, "no admin session available");
  await signInAs(page, realm, token!);
  await page.goto(`/staff/events/${state.eventId}/edit?tab=categories`);
  await expect(page.getByText("Kids · Extemporánea").filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
}

async function openPreviewDialog(page: Page) {
  const expand = page.getByRole("button", { name: "Abrir vista completa" }).filter({ visible: true });
  if (await expand.count()) await expand.first().click();
  else await page.getByRole("button", { name: "Vista previa" }).filter({ visible: true }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  return dialog;
}

test.afterAll(async () => {
  await closeDb();
});

test("public event page shows the gallery carousel", async ({ page }) => {
  await page.goto(`/events/${state.eventSlug}`);
  await expect(page.locator(`img[src*="event_image_event_3046267_media_"]`).first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Imagen siguiente" }).first()).toBeVisible();
});

for (const realm of ["organizer", "admin"] as const) {
  test(`${realm}: Vista previa dialog shows the gallery and the tier guide`, async ({ page }) => {
    await openEditorAs(page, realm);
    const dialog = await openPreviewDialog(page);
    await expect(dialog.locator(`img[src*="event_image_event_3046267_media_"]`).first()).toBeVisible({ timeout: 20_000 });
    await expect(dialog.getByRole("button", { name: "Imagen siguiente" }).first()).toBeVisible();
    await expect(dialog.getByText("Vista de organizador · etapas de precio")).toBeVisible();
  });

  test(`${realm}: console "Vista previa" button (non-editor page) also shows the gallery`, async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "header button is desktop-only");
    const token = realm === "admin" ? state.tokens.admin : state.tokens.organizer;
    test.skip(!token, "no admin session available");
    await signInAs(page, realm, token!);
    // Overview page: the editor never loaded media into the store here.
    await page.goto(`/staff/events/${state.eventId}`);
    await page.getByRole("button", { name: "Vista previa" }).filter({ visible: true }).first().click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.locator(`img[src*="event_image_event_3046267_media_"]`).first()).toBeVisible({ timeout: 20_000 });
    expect(GALLERY_SRC.test((await dialog.locator("img").first().getAttribute("src")) ?? "")).toBeTruthy();
  });
}

test.describe("admin API · price groups", () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== "desktop", "API checks run once");
    test.skip(!state.tokens.admin, "no admin session available");
  });

  test("admin can set, normalise and clear a category's price group", async ({ request }) => {
    const headers = { Authorization: `Bearer ${state.tokens.admin}` };
    const id = state.categoryIds["Medalla virtual"];
    const url = `/api/admin/events/${state.eventId}/categories/${id}`;
    const group = async () =>
      (await queryRows("SELECT price_group FROM event_categories WHERE id = ?", [id]))[0]?.price_group ?? null;
    try {
      expect((await request.patch(url, { headers, data: { price_group: "  Medalla   VIP  " } })).ok()).toBe(true);
      expect(await group()).toBe("Medalla VIP");
      expect((await request.patch(url, { headers, data: { price_group: "x".repeat(90) } })).ok()).toBe(true);
      expect(String(await group())).toHaveLength(60);
      expect((await request.patch(url, { headers, data: { price_group: "" } })).ok()).toBe(true);
      expect(await group()).toBeNull();
    } finally {
      await request.patch(url, { headers, data: { price_group: null } });
    }
  });

  test("a single-member group renders as a plain card (no ladder) on the public API page", async ({ page, request }) => {
    const headers = { Authorization: `Bearer ${state.tokens.admin}` };
    const id = state.categoryIds["Medalla virtual"];
    const url = `/api/admin/events/${state.eventId}/categories/${id}`;
    try {
      expect((await request.patch(url, { headers, data: { price_group: "Solo" } })).ok()).toBe(true);
      await page.goto(`/events/${state.eventSlug}`);
      await page.getByRole("tab", { name: "Precios" }).click();
      const medal = page.locator("div.rounded-xl").filter({ has: page.getByRole("heading", { name: "Medalla virtual", exact: true }) }).last();
      await expect(medal).toBeVisible();
      await expect(medal.getByRole("list")).toHaveCount(0);
    } finally {
      await request.patch(url, { headers, data: { price_group: null } });
    }
  });
});

test.describe("tier guards & hidden prices", () => {
  test.describe.configure({ mode: "serial" });
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== "desktop", "mutating checks run once");
  });
  const staff = () => ({ Authorization: `Bearer ${state.tokens.organizer}` });
  const isoOf = (digits: string) => `${digits.replace(" ", "T")}.000Z`;

  test("API rejects a second simultaneous category in the same group (overlap)", async ({ request }) => {
    const opens = await queryRows(
      "SELECT DATE_FORMAT(registration_opens_at,'%Y-%m-%d %H:%i:%s') o, DATE_FORMAT(registration_closes_at,'%Y-%m-%d %H:%i:%s') c FROM event_categories WHERE id = ?",
      [state.categoryIds["Kids · Regular"]],
    );
    const res = await request.post(`/api/organizer/events/${state.eventId}/categories`, {
      headers: staff(),
      data: {
        name: "Kids · Varonil",
        price_cents: 0,
        price_group: "kids", // case-insensitive match with "Kids"
        registration_opens_at: isoOf(opens[0].o),
        registration_closes_at: isoOf(opens[0].c),
      },
    });
    expect(res.status()).toBe(400);
    expect(JSON.stringify(await res.json())).toMatch(/price_tier_overlap/);
    const rows = await queryRows("SELECT id FROM event_categories WHERE event_id = ? AND name = 'Kids · Varonil'", [state.eventId]);
    expect(rows).toHaveLength(0);
  });

  test("staff edit form keeps the error open instead of silently closing", async ({ page }) => {
    await signInAs(page, "organizer", state.tokens.organizer);
    await page.goto(`/staff/events/${state.eventId}/edit?tab=categories`);
    // Free tier (no payout gate): moving Kids · Extemporánea into "10K" overlaps 10K · Extemporánea.
    await page.getByRole("button", { name: "Editar Kids · Extemporánea" }).filter({ visible: true }).first().click();
    const id = state.categoryIds["Kids · Extemporánea"];
    await page.locator(`#cat-edit-${id}-price-group`).fill("10K");
    await page.getByRole("button", { name: "Guardar cambios" }).filter({ visible: true }).first().click();
    await expect(page.getByRole("alert").filter({ hasText: "estarían a la venta al mismo tiempo" })).toBeVisible();
    await expect(page.locator(`#cat-edit-${id}-price-group`)).toBeVisible(); // still editing
    const g = await queryRows("SELECT price_group FROM event_categories WHERE id = ?", [id]);
    expect(g[0].price_group).toBe("Kids");
  });

  test("gap between tiers: the card shows the next tier with its price hidden", async ({ page, request }) => {
    const id = state.categoryIds["10K · Regular"];
    const [orig] = await queryRows(
      "SELECT DATE_FORMAT(registration_opens_at,'%Y-%m-%d %H:%i:%s') o FROM event_categories WHERE id = ?",
      [id],
    );
    const url = `/api/organizer/events/${state.eventId}/categories/${id}`;
    try {
      const later = new Date(Date.now() + 86_400_000).toISOString();
      expect((await request.patch(url, { headers: staff(), data: { registration_opens_at: later } })).ok()).toBe(true);
      await page.goto(`/events/${state.eventSlug}`);
      await page.getByRole("tab", { name: "Precios" }).click();
      const card = page.locator("div.rounded-xl").filter({ has: page.getByRole("heading", { name: "10K · Regular", exact: true }) }).last();
      await expect(card.getByRole("timer")).toContainText("Abre en");
      await expect(card).not.toContainText("610");
      await expect(card).not.toContainText("550");
      await expect(card.getByRole("button", { name: "Inscribirme" })).toHaveCount(0);
    } finally {
      await request.patch(url, { headers: staff(), data: { registration_opens_at: isoOf(orig.o) } });
    }
  });
});
