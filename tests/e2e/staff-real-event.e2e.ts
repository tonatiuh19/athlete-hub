/**
 * Staff E2E: the real México Imparable draft (read-only) seen by an admin and by its owner Mirna,
 * plus organizer isolation between the real organizer and the seeded test organizer.
 */
import { expect, test, type Page } from "@playwright/test";
import { loadState, signInAs } from "./support/state";
import { REAL_EVENT } from "./support/constants";

const state = loadState();
const STAGES = ["Preventa", "Regular", "Extemporánea"];
const NAMES = ["6K", "12K", "21K"].flatMap((d) => STAGES.map((s) => `${d} · ${s}`));

async function openCategories(page: Page, eventId: number) {
  // Event console sidebar link "Boletos" → /staff/events/:id/edit?tab=categories
  await page.goto(`/staff/events/${eventId}/edit?tab=categories`);
  await expect(page.getByRole("heading", { name: /Raíces del Sol 2027/ }).first()).toBeVisible({ timeout: 30_000 });
}

for (const who of ["admin", "mirna"] as const) {
  test(`${who} sees the 9 price-stage categories of the real draft`, async ({ page }) => {
    const token = state.tokens[who];
    test.skip(!token, `${who} session unavailable`);
    await signInAs(page, who === "admin" ? "admin" : "organizer", token!);
    await openCategories(page, REAL_EVENT.id);
    for (const name of NAMES) {
      await expect(page.getByText(name, { exact: false }).filter({ visible: true }).first(), name).toBeVisible();
    }
  });
}

test.describe("organizer API isolation", () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== "desktop", "API checks run once");
  });

  test("Mirna's event API returns the 9 stages with their UTC windows", async ({ request }) => {
    test.skip(!state.tokens.mirna, "no Mirna session");
    const res = await request.get(`/api/organizer/events/${REAL_EVENT.id}`, {
      headers: { Authorization: `Bearer ${state.tokens.mirna}`, "X-Auth-Realm": "staff" },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    const cats = (body.categories ?? []) as Array<Record<string, string>>;
    expect(cats).toHaveLength(REAL_EVENT.categoryCount);
    const preventa = cats.filter((c) => c.name.endsWith("Preventa"));
    expect(preventa).toHaveLength(3);
    // 16 dic 2026 00:00 Tulum (UTC−5) = 05:00 UTC
    for (const c of preventa) expect(String(c.registration_opens_at)).toMatch(/2026-12-16[ T]05:00:00/);
  });

  test("another organizer cannot read the real event", async ({ request }) => {
    const res = await request.get(`/api/organizer/events/${REAL_EVENT.id}`, {
      headers: { Authorization: `Bearer ${state.tokens.organizer}`, "X-Auth-Realm": "staff" },
    });
    expect([403, 404]).toContain(res.status());
  });

  test("Mirna cannot read the test organizer's event", async ({ request }) => {
    test.skip(!state.tokens.mirna, "no Mirna session");
    const res = await request.get(`/api/organizer/events/${state.eventId}`, {
      headers: { Authorization: `Bearer ${state.tokens.mirna}`, "X-Auth-Realm": "staff" },
    });
    expect([403, 404]).toContain(res.status());
  });

  test("an athlete token is refused on organizer routes", async ({ request }) => {
    const res = await request.get(`/api/organizer/events/${REAL_EVENT.id}`, {
      headers: { Authorization: `Bearer ${state.tokens.athlete}` },
    });
    expect([401, 403]).toContain(res.status());
  });
});
