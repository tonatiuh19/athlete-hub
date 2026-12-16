/**
 * Staff "Reenviar confirmación" (registration detail sheet, /staff/events/:id/ops) — desktop +
 * mobile — and the organizer-scoped API behind it: event scoping (another organizer's
 * registration → 404) and the 1-per-60s rate limit (429). Registrations are created through the
 * staff manual-registration API on the seeded test event (managed @test.local guests → no
 * automatic claim email, so the first resend is not rate limited).
 */
import { expect, test, type APIRequestContext } from "@playwright/test";
import { closeDb, queryRows } from "./support/db";
import { loadState, signInAs } from "./support/state";

const state = loadState();
const staff = { Authorization: `Bearer ${state.tokens.organizer}` };
const hub = `/api/organizer/events/${state.eventId}`;
const resendUrl = (eventId: number, registrationId: number) =>
  `/api/organizer/events/${eventId}/registrations/${registrationId}/resend-confirmation`;

test.afterAll(async () => {
  await closeDb();
});

/** Confirmed comp registration for a managed guest; returns its id + athlete email. */
async function createRegistration(request: APIRequestContext, tag: string) {
  const email = `e2e-resend-${tag}-${state.runId}@test.local`;
  const res = await request.post(`${hub}/registrations`, {
    headers: staff,
    data: {
      event_category_id: state.categoryIds["10K · Regular"],
      athlete_email: email,
      create_guest: true,
      guest_first_name: "Reenvío",
      guest_last_name: `Prueba ${tag}`,
      guest_date_of_birth: "1990-05-05",
      guest_gender: "female",
      managed_by_purchaser: true,
      purchaser_athlete_id: state.athleteId,
      comp: true,
      waiver_waived: true,
    },
  });
  expect(res.status(), await res.text()).toBe(201);
  const body = await res.json();
  return { id: Number(body.registration.id), email, name: `Reenvío Prueba ${tag}` };
}

async function confirmationRows(registrationId: number) {
  return queryRows(
    `SELECT status, to_address FROM notification_queue
      WHERE JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.type')) = 'registration_confirmed'
        AND JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.registration_id')) = ?`,
    [String(registrationId)],
  );
}

async function openDetail(page: import("@playwright/test").Page, name: string) {
  await signInAs(page, "organizer", state.tokens.organizer);
  await page.goto(`/staff/events/${state.eventId}/ops`);
  const search = page.getByPlaceholder(/Buscar/).filter({ visible: true }).first();
  await search.fill(name);
  const sheet = page.getByRole("dialog").filter({ hasText: "Detalle de inscripción" });
  // The debounced search re-renders the list (row / mobile card) — retry until the sheet opens.
  await expect(async () => {
    await page.getByText(name).filter({ visible: true }).first().click({ timeout: 5_000 });
    await expect(sheet).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  return sheet;
}

test("Reenviar confirmación sends the email and confirms with a toast", async ({ page, request }, info) => {
  const reg = await createRegistration(request, `ui-${info.project.name}`);
  expect(await confirmationRows(reg.id)).toHaveLength(0);

  const sheet = await openDetail(page, reg.name);
  const button = sheet.getByRole("button", { name: "Reenviar confirmación" });
  await expect(button).toBeVisible();
  await expect(button).toBeEnabled();
  const response = page.waitForResponse((r) => r.url().includes(`/registrations/${reg.id}/resend-confirmation`));
  await button.click();
  expect((await response).status()).toBe(200);
  await expect(page.getByText(`Correo de confirmación reenviado a ${reg.email}`).first()).toBeVisible();
  await expect(button).toBeEnabled();

  const rows = await confirmationRows(reg.id);
  expect(rows).toHaveLength(1);
  expect(rows[0].to_address).toBe(reg.email);

  // A second click within 60s is refused by the server and explained in a toast.
  await button.click();
  await expect(page.getByText(/Se acaba de enviar un correo de confirmación/).first()).toBeVisible();
  expect(await confirmationRows(reg.id)).toHaveLength(1);
});

test("no resend button for a cancelled registration", async ({ page, request }, info) => {
  const reg = await createRegistration(request, `cancel-${info.project.name}`);
  const cancel = await request.patch(`${hub}/registrations/${reg.id}/cancel`, { headers: staff });
  expect(cancel.status(), await cancel.text()).toBe(200);

  const sheet = await openDetail(page, reg.name);
  await expect(sheet.getByText(reg.email).first()).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Reenviar confirmación" })).toHaveCount(0);

  const api = await request.post(resendUrl(state.eventId, reg.id), { headers: staff });
  expect(api.status()).toBe(409);
  expect((await api.json()).code).toBe("registration_not_confirmed");
});

test.describe("API", () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== "desktop", "API checks run once");
  });

  test("rate limit: second resend within 60s → 429 with Retry-After", async ({ request }) => {
    const reg = await createRegistration(request, "rate");
    const first = await request.post(resendUrl(state.eventId, reg.id), { headers: staff });
    expect(first.status(), await first.text()).toBe(200);
    expect(await first.json()).toMatchObject({ ok: true, sent: true, email: reg.email });

    const second = await request.post(resendUrl(state.eventId, reg.id), { headers: staff });
    expect(second.status()).toBe(429);
    const body = await second.json();
    expect(body.code).toBe("resend_rate_limited");
    expect(body.retryAfterSeconds).toBeGreaterThan(0);
    expect(body.retryAfterSeconds).toBeLessThanOrEqual(60);
    expect(Number(second.headers()["retry-after"])).toBeGreaterThan(0);
    expect(await confirmationRows(reg.id)).toHaveLength(1);
  });

  test("an organizer cannot resend another organizer's registration", async ({ request }) => {
    test.skip(!state.paid, "needs the paid fixture's organizer/event");
    const [other] = await queryRows("SELECT id FROM registrations WHERE event_id = ? LIMIT 1", [state.paid!.eventId]);
    test.skip(!other, "paid suite created no registration to probe");
    const otherId = Number(other.id);
    const before = (await confirmationRows(otherId)).length;

    // Other organizer's event in the path → event not accessible.
    const viaOtherEvent = await request.post(resendUrl(state.paid!.eventId, otherId), { headers: staff });
    expect(viaOtherEvent.status()).toBe(404);
    // Own event in the path, foreign registration id → not in this event.
    const viaOwnEvent = await request.post(resendUrl(state.eventId, otherId), { headers: staff });
    expect(viaOwnEvent.status()).toBe(404);
    expect((await viaOwnEvent.json()).code).toBe("registration_not_found");

    expect(await confirmationRows(otherId)).toHaveLength(before);
  });

  test("unauthenticated → 401", async ({ request }) => {
    const res = await request.post(resendUrl(state.eventId, 1));
    expect(res.status()).toBe(401);
  });
});
