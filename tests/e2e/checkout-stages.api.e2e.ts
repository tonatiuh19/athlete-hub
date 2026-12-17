/**
 * Backend E2E (real HTTP against the running app + real DB): price-stage windows, required
 * shirt-size field, free registration, duplicates, marketplace "from" price.
 */
import { expect, test } from "@playwright/test";
import { loadState } from "./support/state";
import { REAL_EVENT } from "./support/constants";
import { closeDb, queryRows } from "./support/db";

test.describe.configure({ mode: "serial" });
test.beforeEach(({}, info) => {
  test.skip(info.project.name !== "desktop", "API checks run once");
});

const state = loadState();
const auth = { Authorization: `Bearer ${state.tokens.athlete}` };
const checkoutUrl = `/api/events/${state.eventSlug}/register/checkout`;
const cat = (name: string) => state.categoryIds[name];

test("public event detail exposes every category with its own window", async ({ request }) => {
  const res = await request.get(`/api/events/${state.eventSlug}`);
  expect(res.status()).toBe(200);
  const body = await res.json();
  const cats = body.categories as Array<Record<string, unknown>>;
  expect(cats).toHaveLength(7);
  // Tier metadata is public so the client can build the ladder; ungrouped stays null.
  expect(cats.find((c) => c.name === "Kids · Regular")?.price_group).toBe("Kids");
  expect(cats.find((c) => c.name === "Medalla virtual")?.price_group ?? null).toBeNull();
  for (const c of cats) {
    expect(c.registration_opens_at, String(c.name)).toBeTruthy();
    expect(c.registration_closes_at, String(c.name)).toBeTruthy();
  }
});

test("checkout rejects a closed stage (Preventa) with 409 registration_closed", async ({ request }) => {
  const res = await request.post(checkoutUrl, {
    headers: auth,
    data: { categoryId: cat("Kids · Preventa"), fieldValues: { talla_playera: "M" }, idempotencyKey: `${state.runId}-closed` },
  });
  expect(res.status()).toBe(409);
  expect((await res.json()).code).toBe("registration_closed");
  // A rejected checkout must not leave the guest's athlete account behind (transaction rolled back).
  const orphans = await queryRows(
    "SELECT id FROM athletes WHERE email = ?",
    [`e2e-guest-${state.runId}@test.local`],
  );
  expect(orphans).toHaveLength(0);
});

test.afterAll(async () => {
  await closeDb();
});

test("checkout rejects an upcoming stage with 409 registration_not_open", async ({ request }) => {
  const res = await request.post(checkoutUrl, {
    headers: auth,
    data: { categoryId: cat("Kids · Extemporánea"), fieldValues: { talla_playera: "M" }, idempotencyKey: `${state.runId}-upcoming` },
  });
  expect(res.status()).toBe(409);
  expect((await res.json()).code).toBe("registration_not_open");
});

test("checkout without a session is rejected", async ({ request }) => {
  const res = await request.post(checkoutUrl, {
    data: { categoryId: cat("Kids · Regular"), fieldValues: { talla_playera: "M" }, idempotencyKey: `${state.runId}-anon` },
  });
  expect(res.status()).toBe(401);
});

test("required shirt size: missing → 400, unknown option → 400", async ({ request }) => {
  const missing = await request.post(checkoutUrl, {
    headers: auth,
    data: { categoryId: cat("Kids · Regular"), fieldValues: {}, idempotencyKey: `${state.runId}-nofield` },
  });
  expect(missing.status()).toBe(400);
  expect(JSON.stringify(await missing.json())).toMatch(/talla/i);

  const bogus = await request.post(checkoutUrl, {
    headers: auth,
    data: { categoryId: cat("Kids · Regular"), fieldValues: { talla_playera: "XXXXL" }, idempotencyKey: `${state.runId}-bogus` },
  });
  expect(bogus.status(), "select answers outside the option list must be rejected").toBe(400);
});

test("open free stage: checkout + confirm registers, then a second registration is refused", async ({ request }) => {
  const checkout = await request.post(checkoutUrl, {
    headers: auth,
    data: { categoryId: cat("Kids · Regular"), fieldValues: { talla_playera: "M" }, idempotencyKey: `${state.runId}-ok` },
  });
  expect(checkout.status()).toBe(200);
  const { paymentPublicUuid } = await checkout.json();
  expect(paymentPublicUuid).toBeTruthy();

  const confirm = await request.post(`/api/events/${state.eventSlug}/register/confirm`, {
    headers: auth,
    data: { paymentPublicUuid },
  });
  expect(confirm.status()).toBe(200);

  const again = await request.post(checkoutUrl, {
    headers: auth,
    data: { categoryId: cat("Kids · Regular"), fieldValues: { talla_playera: "L" }, idempotencyKey: `${state.runId}-dup` },
  });
  expect(again.status()).toBe(409);
  expect((await again.json()).code).toBe("already_registered");
});

test("sold-out tier hands over early: full Kids · Regular opens Kids · Extemporánea", async ({ request, page }) => {
  const guestLine = (key: string) => ({
    idempotencyKey: `${state.runId}-${key}`,
    lineItems: [
      {
        lineId: "g1",
        participantType: "guest",
        categoryId: cat("Kids · Extemporánea"),
        fieldValues: { talla_playera: "S" },
        guest: {
          firstName: "Etapa",
          lastName: "E2E",
          email: `e2e-tier-${state.runId}@test.local`,
          dateOfBirth: "1995-03-03",
          gender: "female",
        },
      },
    ],
  });
  // Before: Extemporánea has not opened yet.
  const before = await request.post(checkoutUrl, { headers: auth, data: guestLine("tier-before") });
  expect(before.status()).toBe(409);
  expect((await before.json()).code).toBe("registration_not_open");

  // The previous test registered one athlete: capacity 1 sells Kids · Regular out.
  await queryRows("UPDATE event_categories SET capacity = 1 WHERE id = ?", [cat("Kids · Regular")]);
  try {
    await page.goto(`/events/${state.eventSlug}`);
    await page.getByRole("tab", { name: "Precios" }).click();
    await expect(page.getByRole("heading", { name: "Kids · Extemporánea", exact: true })).toBeVisible();
    const ladder = page.getByRole("list", { name: /Kids/ });
    await expect(ladder.getByRole("listitem").filter({ hasText: "Agotada" })).toContainText("Regular");
    await expect(ladder.locator('[aria-current="step"]')).toContainText("Extemporánea");

    const after = await request.post(checkoutUrl, { headers: auth, data: guestLine("tier-after") });
    expect(after.status(), await after.text()).toBe(200);
  } finally {
    await queryRows("UPDATE event_categories SET capacity = NULL WHERE id = ?", [cat("Kids · Regular")]);
  }
});

async function marketplaceFromPrice(request: import("@playwright/test").APIRequestContext): Promise<number> {
  const res = await request.get(`/api/events?q=${encodeURIComponent(state.runId)}`);
  expect(res.status()).toBe(200);
  const body = await res.json();
  const list = (body.events ?? body.items ?? body.data ?? []) as Array<Record<string, unknown>>;
  const hit = list.find((e) => Number(e.id) === state.eventId);
  expect(hit, "seeded event should be searchable by run id").toBeTruthy();
  return Number(hit!.from_price_cents);
}

test("marketplace 'from' price: open free Kids wins; without Kids, closed $430 Preventa is skipped", async ({ request }) => {
  expect(await marketplaceFromPrice(request)).toBe(0);

  const staff = { Authorization: `Bearer ${state.tokens.organizer}`, "X-Auth-Realm": "staff" };
  const kids = ["Kids · Preventa", "Kids · Regular", "Kids · Extemporánea"].map(cat);
  try {
    // Fixture toggle, not the feature under test: earlier specs leave a confirmed athlete in
    // Kids · Regular, and organizers may not deactivate a ticket type with confirmed registrants
    // on a published event (409, see published-event-change.e2e.ts) — flip it in the DB instead.
    await queryRows("UPDATE event_categories SET is_active = 0 WHERE event_id = ? AND id IN (?)", [state.eventId, kids]);
    // "Desde" = ticket (list) price of what is on sale: Regular $550 — not the closed $430
    // Preventa nor the future $650 tier, and never a fee-inclusive total.
    expect(await marketplaceFromPrice(request)).toBe(55000);
  } finally {
    for (const id of kids) {
      await request.patch(`/api/organizer/events/${state.eventId}/categories/${id}`, { headers: staff, data: { is_active: true } });
    }
  }
});

test("the real México Imparable event is public only once published", async ({ request }) => {
  // Read-only. The event went live in Dec 2026, so the expectation follows its stored status.
  const [row] = await queryRows("SELECT status, visibility FROM events WHERE id = ?", [REAL_EVENT.id]);
  const isPublic = row?.status === "published" && row?.visibility === "public";
  const res = await request.get(`/api/events/${REAL_EVENT.slug}`);
  expect(res.status()).toBe(isPublic ? 200 : 404);
});

test("group checkout also enforces each line's stage window (closed Preventa → 409)", async ({ request }) => {
  const res = await request.post(checkoutUrl, {
    headers: auth,
    data: {
      idempotencyKey: `${state.runId}-group-closed`,
      lineItems: [
        {
          lineId: "g1",
          participantType: "guest",
          categoryId: cat("Kids · Preventa"),
          fieldValues: { talla_playera: "S" },
          guest: {
            firstName: "Invitada",
            lastName: "E2E",
            email: `e2e-guest-${state.runId}@test.local`,
            dateOfBirth: "1995-03-03",
            gender: "female",
          },
        },
      ],
    },
  });
  expect(res.status()).toBe(409);
  expect((await res.json()).code).toBe("registration_closed");
});
