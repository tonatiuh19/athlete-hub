/**
 * Staff category form E2E (desktop + mobile): editing / creating a price stage's window in the
 * browser (timezone America/Cancun, UTC−5) must store the right UTC instant, and the athlete side
 * must reflect it. Runs as the seeded test organizer on the test event only.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { loadState, signInAs } from "./support/state";
import { closeDb, queryRows, storedCategoryWindow } from "./support/db";

test.describe.configure({ mode: "serial" });

const state = loadState();
const staff = { Authorization: `Bearer ${state.tokens.organizer}` };
const catUrl = (id: number) => `/api/organizer/events/${state.eventId}/categories/${id}`;
const isoOf = (utcDigits: string) => `${utcDigits.replace(" ", "T")}.000Z`;

/** Cancun calendar date (YYYY-MM-DD) of a stored UTC DATETIME. */
function cancunDate(utcDigits: string): string {
  return new Date(Date.parse(isoOf(utcDigits)) - 5 * 3_600_000).toISOString().slice(0, 10);
}

async function openCategories(page: Page) {
  await signInAs(page, "organizer", state.tokens.organizer);
  await page.goto(`/staff/events/${state.eventId}/edit?tab=categories`);
  await expect(page.getByText("Kids · Extemporánea").filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
}

/** Picker popover / drawer: choose HH:00 on the already-selected (or just-picked) date. */
async function pickTime(page: Page, hour: string) {
  const picker = page.getByRole("dialog").filter({ hasText: "Hora" }).last();
  await picker.getByRole("button", { name: hour, exact: true }).click();
  await picker.getByRole("button", { name: ":00", exact: true }).click();
  await expect(picker).toBeHidden();
}

function editForm(page: Page, categoryId: number): Locator {
  return page
    .locator("div")
    .filter({ has: page.locator(`#cat-edit-${categoryId}-reg-opens`) })
    .filter({ has: page.getByRole("button", { name: "Cancelar" }) })
    .last();
}

test.afterAll(async () => {
  await closeDb();
});

test("editing a stage's opening time in Cancun stores the matching UTC instant", async ({ page, request }) => {
  const id = state.categoryIds["Kids · Extemporánea"];
  const original = await storedCategoryWindow(id);
  expect(original?.opens).toBeTruthy();
  const day = cancunDate(original!.opens!);

  try {
    await openCategories(page);
    await page.getByRole("button", { name: "Editar Kids · Extemporánea" }).filter({ visible: true }).first().click();
    await page.locator(`#cat-edit-${id}-reg-opens`).click();
    // 23:00 (later the same day): moving earlier would overlap Kids · Regular, which the
    // tier guard now rejects (covered in staff-admin-tiers-gallery).
    await pickTime(page, "23");
    await editForm(page, id).getByRole("button", { name: "Guardar cambios" }).click();

    // 23:00 in Cancun (UTC−5, no DST) == 04:00 UTC the next calendar day.
    const expected = new Date(Date.parse(`${day}T23:00:00-05:00`)).toISOString().slice(0, 19).replace("T", " ");
    await expect.poll(async () => (await storedCategoryWindow(id))?.opens, { timeout: 15_000 }).toBe(expected);
    // Closing bound untouched.
    expect((await storedCategoryWindow(id))?.closes).toBe(original!.closes);

    // Athlete side: public API serves the same instant; the page still shows it as upcoming.
    const pub = await (await request.get(`/api/events/${state.eventSlug}`)).json();
    const cat = (pub.categories as Array<{ id: number; registration_opens_at: string }>).find((c) => c.id === id);
    expect(Date.parse(cat!.registration_opens_at)).toBe(Date.parse(`${day}T23:00:00-05:00`));
  } finally {
    const r = await request.patch(catUrl(id), {
      headers: staff,
      data: { registration_opens_at: isoOf(original!.opens!), registration_closes_at: isoOf(original!.closes!) },
    });
    expect(r.ok()).toBe(true);
  }
});

test("adding a new stage with an opening date keeps the date (UTC)", async ({ page, request }, info) => {
  const name = `E2E Etapa nueva ${info.project.name}`;
  let createdId: number | null = null;
  try {
    await openCategories(page);
    await page.locator("#cat-new-name").fill(name);
    await page.locator("#cat-new-price").fill("0");

    await page.locator("#cat-new-reg-opens").click();
    const picker = page.getByRole("dialog").last();
    const cell = picker.locator('td[data-day$="-28"]:not([data-outside])').first();
    const pickedDay = await cell.getAttribute("data-day");
    expect(pickedDay).toMatch(/^\d{4}-\d{2}-28$/);
    await cell.getByRole("button").click();
    await pickTime(page, "00");

    await page.getByRole("button", { name: "Agregar tipo de boleto", exact: true }).filter({ visible: true }).last().click();

    await expect
      .poll(async () => {
        const rows = await queryRows(
          `SELECT id, DATE_FORMAT(registration_opens_at, '%Y-%m-%d %H:%i:%s') AS opens
             FROM event_categories WHERE event_id = ? AND name = ?`,
          [state.eventId, name],
        );
        createdId = rows[0] ? Number(rows[0].id) : null;
        return rows[0]?.opens ?? "missing";
      }, { timeout: 15_000 })
      .toBe(`${pickedDay} 05:00:00`);
  } finally {
    if (createdId) await request.delete(catUrl(createdId), { headers: staff });
  }
});

test.describe("API window validation", () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== "desktop", "API checks run once");
  });

  test("create honors an offset instant and rejects an inverted window", async ({ request }) => {
    const createUrl = `/api/organizer/events/${state.eventId}/categories`;
    const bad = await request.post(createUrl, {
      headers: staff,
      data: {
        name: "E2E invertida",
        price_cents: 0,
        registration_opens_at: "2027-01-10T00:00:00-05:00",
        registration_closes_at: "2027-01-09T00:00:00-05:00",
      },
    });
    expect(bad.status()).toBe(400);

    const ok = await request.post(createUrl, {
      headers: staff,
      data: { name: "E2E offset", price_cents: 0, registration_opens_at: "2027-01-10T00:00:00-05:00" },
    });
    expect(ok.status()).toBeLessThan(300);
    const rows = await queryRows(
      `SELECT id, DATE_FORMAT(registration_opens_at, '%Y-%m-%d %H:%i:%s') AS opens
         FROM event_categories WHERE event_id = ? AND name = 'E2E offset'`,
      [state.eventId],
    );
    expect(rows[0]?.opens).toBe("2027-01-10 05:00:00");
    await request.delete(catUrl(Number(rows[0].id)), { headers: staff });
  });

  test("patch rejects garbage dates and a close before the stored open", async ({ request }) => {
    const id = state.categoryIds["Kids · Extemporánea"];
    const before = await storedCategoryWindow(id);
    expect((await request.patch(catUrl(id), { headers: staff, data: { registration_opens_at: "not a date" } })).status()).toBe(400);
    expect(
      (await request.patch(catUrl(id), { headers: staff, data: { registration_closes_at: "2000-01-01T00:00:00Z" } })).status(),
    ).toBe(400);
    expect(await storedCategoryWindow(id)).toEqual(before);
  });
});
