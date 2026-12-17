/**
 * Post-purchase registration answers + profile eligibility guard.
 *  - Staff "Editar respuestas" in the registration detail sheet (desktop + mobile): athlete-owned
 *    data (name/email/gender/DOB) is read-only with its legend, Yup validation, save + toast,
 *    audit_logs row with before/after, updated confirmation email (QR inline + PDF manifest).
 *  - API: organizer scoping (another organizer's registration → 404), server-side validation.
 *  - Athlete: answers read-only in Mi Triboo with "contact the organizer"; a gender change that
 *    breaks an active women-only registration is blocked (API 409 + UI explanation).
 * Everything lives on the seeded "(Test Event)"; the extra category/fields are deactivated/removed
 * in afterAll, the rest goes with global teardown.
 */
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { closeDb, queryRows } from "./support/db";
import { loadState, signInAs } from "./support/state";

const state = loadState();
const staff = { Authorization: `Bearer ${state.tokens.organizer}` };
const hub = `/api/organizer/events/${state.eventId}`;
const answersUrl = (eventId: number, registrationId: number, realm = "organizer") =>
  `/api/${realm}/events/${eventId}/registrations/${registrationId}/field-values`;

let femaleCategoryId = 0;
let clubFieldId = 0;
let yearsFieldId = 0;
let athleteRegId = 0;

test.beforeAll(async ({ request }) => {
  test.skip(!state.athleteAnswersId || !state.tokens.athleteAnswers, "seed predates athleteAnswers");
  const existing = await queryRows("SELECT id FROM event_categories WHERE event_id = ? AND name = 'Femenil E2E'", [
    state.eventId,
  ]);
  if (existing.length) {
    femaleCategoryId = Number(existing[0].id);
    await queryRows("UPDATE event_categories SET is_active = 1 WHERE id = ?", [femaleCategoryId]);
  } else {
    await queryRows(
      `INSERT INTO event_categories (public_uuid, event_id, name, distance_km, price_cents, gender_restriction,
         min_age, sort_order, is_active, registration_opens_at, registration_closes_at)
       VALUES (UUID(), ?, 'Femenil E2E', 5, 0, 'female', 14, 99, 1, NOW() - INTERVAL 1 DAY, NOW() + INTERVAL 20 DAY)`,
      [state.eventId],
    );
    const [row] = await queryRows("SELECT id FROM event_categories WHERE event_id = ? AND name = 'Femenil E2E'", [
      state.eventId,
    ]);
    femaleCategoryId = Number(row.id);
  }
  // "Club" is required but scoped to the Femenil E2E category only, so checkouts of the seeded
  // categories (other specs) are unaffected.
  for (const [key, label, type, required, scope, order] of [
    ["club_e2e", "Club (E2E)", "text", 1, "selected_categories", 10],
    ["anios_corriendo_e2e", "Años corriendo (E2E)", "number", 0, "all_categories", 11],
  ] as const) {
    await queryRows(
      `INSERT IGNORE INTO event_registration_fields (event_id, field_key, label, field_type, is_required, sort_order, is_active, scope_type)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
      [state.eventId, key, label, type, required, order, scope],
    );
  }
  const fields = await queryRows(
    "SELECT id, field_key FROM event_registration_fields WHERE event_id = ? AND field_key IN ('club_e2e','anios_corriendo_e2e')",
    [state.eventId],
  );
  clubFieldId = Number(fields.find((f) => f.field_key === "club_e2e")!.id);
  yearsFieldId = Number(fields.find((f) => f.field_key === "anios_corriendo_e2e")!.id);
  await queryRows(
    "INSERT IGNORE INTO event_registration_field_categories (event_registration_field_id, event_category_id) VALUES (?, ?)",
    [clubFieldId, femaleCategoryId],
  );

  // The athlete-owned registration (women-only category) used by the athlete-side tests.
  const [already] = await queryRows(
    "SELECT id FROM registrations WHERE event_id = ? AND athlete_id = ? AND status = 'confirmed' LIMIT 1",
    [state.eventId, state.athleteAnswersId],
  );
  if (already) {
    athleteRegId = Number(already.id);
  } else {
    const res = await request.post(`${hub}/registrations`, {
      headers: staff,
      data: {
        event_category_id: femaleCategoryId,
        athlete_id: state.athleteAnswersId,
        comp: true,
        waiver_waived: true,
        field_values: { talla_playera: "S", club_e2e: "Corredoras Tulum" },
      },
    });
    expect(res.status(), await res.text()).toBe(201);
    athleteRegId = Number((await res.json()).registration.id);
  }
});

test.afterAll(async () => {
  if (femaleCategoryId) {
    await queryRows("UPDATE event_categories SET is_active = 0 WHERE id = ?", [femaleCategoryId]);
  }
  await queryRows("DELETE FROM event_registration_fields WHERE id IN (?, ?)", [clubFieldId || 0, yearsFieldId || 0]);
  await closeDb();
});

async function createGuestRegistration(request: APIRequestContext, tag: string) {
  const email = `e2e-answers-${tag}-${state.runId}@test.local`;
  const res = await request.post(`${hub}/registrations`, {
    headers: staff,
    data: {
      event_category_id: femaleCategoryId,
      athlete_email: email,
      create_guest: true,
      guest_first_name: "Respuestas",
      guest_last_name: `Staff ${tag}`,
      guest_date_of_birth: "1991-07-07",
      guest_gender: "female",
      managed_by_purchaser: true,
      purchaser_athlete_id: state.athleteId,
      comp: true,
      waiver_waived: true,
      field_values: { talla_playera: "M", club_e2e: "Club Inicial" },
    },
  });
  expect(res.status(), await res.text()).toBe(201);
  const body = await res.json();
  return { id: Number(body.registration.id), email, name: `Respuestas Staff ${tag}` };
}

async function storedAnswer(registrationId: number, fieldKey: string) {
  const [row] = await queryRows(
    `SELECT fv.value_text, fv.updated_at FROM registration_field_values fv
       JOIN event_registration_fields f ON f.id = fv.field_id
      WHERE fv.registration_id = ? AND f.field_key = ?`,
    [registrationId, fieldKey],
  );
  return row as { value_text: string; updated_at: Date | null } | undefined;
}

async function auditRows(registrationId: number) {
  return queryRows(
    `SELECT actor_type, actor_id, metadata_json FROM audit_logs
      WHERE action = 'registration.answers_updated' AND entity_type = 'registration' AND entity_id = ?
      ORDER BY id`,
    [registrationId],
  );
}

async function confirmationRows(registrationId: number) {
  return queryRows(
    `SELECT status, JSON_EXTRACT(payload_json, '$.attachments') AS attachments FROM notification_queue
      WHERE JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.type')) = 'registration_confirmed'
        AND JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.registration_id')) = ?
      ORDER BY id`,
    [String(registrationId)],
  );
}

function parseJson<T>(raw: unknown): T {
  return (typeof raw === "string" ? JSON.parse(raw) : raw) as T;
}

async function openDetail(page: Page, name: string) {
  await signInAs(page, "organizer", state.tokens.organizer);
  await page.goto(`/staff/events/${state.eventId}/ops`);
  const search = page.getByPlaceholder(/Buscar/).filter({ visible: true }).first();
  await search.fill(name);
  const sheet = page.getByRole("dialog").filter({ hasText: "Detalle de inscripción" });
  await expect(async () => {
    await page.getByText(name).filter({ visible: true }).first().click({ timeout: 5_000 });
    await expect(sheet).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  return sheet;
}

test("staff edits registration answers: read-only athlete data, validation, save, audit + email", async ({ page, request }, info) => {
  const reg = await createGuestRegistration(request, info.project.name);
  const sheet = await openDetail(page, reg.name);
  const panel = sheet.getByTestId("registration-answers-panel");
  await panel.scrollIntoViewIfNeeded();

  // Athlete-owned data: shown, not editable, with the legend.
  await expect(panel.getByTestId("athlete-owned-name")).toContainText(reg.name);
  await expect(panel.getByTestId("athlete-owned-email")).toContainText(reg.email);
  await expect(panel.getByTestId("athlete-owned-gender")).toContainText("Femenino");
  await expect(panel.getByTestId("athlete-owned-dob")).toContainText("1991");
  await expect(panel.getByTestId("athlete-owned-legend")).toContainText(
    "El nombre y el correo pertenecen a la cuenta del atleta y solo él puede cambiarlos desde su perfil en Mi Triboo.",
  );
  await expect(panel.getByTestId("athlete-owned-legend")).toBeVisible();
  await expect(panel.getByTestId("answer-talla_playera")).toHaveText("M");

  await panel.getByTestId("edit-answers").click();
  const form = panel.getByTestId("answers-edit-form");
  await expect(form).toBeVisible();
  // Name / email are never inputs in the form.
  await expect(form.getByRole("textbox", { name: /Nombre|Correo/ })).toHaveCount(0);

  // Yup validation (required field) blocks the request.
  const club = form.getByLabel(/Club \(E2E\)/);
  await expect(club).toHaveValue("Club Inicial");
  await club.fill("");
  await club.blur();
  let putCalls = 0;
  page.on("request", (r) => {
    if (r.method() === "PUT" && r.url().includes(`/registrations/${reg.id}/field-values`)) putCalls += 1;
  });
  await form.getByTestId("save-answers").click();
  await expect(form.getByTestId("answer-error-club_e2e")).toHaveText("Requerido");
  expect(putCalls).toBe(0);

  await form.getByLabel(/Años corriendo \(E2E\)/).fill("7");
  await club.fill("Jaguares Running");
  await form.getByRole("combobox").first().click();
  await page.getByRole("option", { name: "XL", exact: true }).click();
  await expect(form.getByTestId("answers-notify-athlete")).toBeChecked();

  const response = page.waitForResponse((r) => r.url().includes(`/registrations/${reg.id}/field-values`));
  await form.getByTestId("save-answers").click();
  const res = await response;
  expect(res.status(), await res.text()).toBe(200);
  const body = await res.json();
  expect(body.changed_keys.sort()).toEqual(["anios_corriendo_e2e", "club_e2e", "talla_playera"]);
  expect(body.email_sent).toBe(true);
  await expect(page.getByText("Respuestas actualizadas").first()).toBeVisible();
  await expect(sheet.getByTestId("answer-talla_playera")).toHaveText("XL");
  await expect(sheet.getByTestId("answer-club_e2e")).toHaveText("Jaguares Running");

  expect((await storedAnswer(reg.id, "talla_playera"))?.value_text).toBe("XL");
  expect((await storedAnswer(reg.id, "talla_playera"))?.updated_at).toBeTruthy();
  expect((await storedAnswer(reg.id, "anios_corriendo_e2e"))?.value_text).toBe("7");

  const audits = await auditRows(reg.id);
  expect(audits).toHaveLength(1);
  expect(audits[0].actor_type).toBe("organizer_member");
  expect(Number(audits[0].actor_id)).toBe(state.memberId);
  const meta = parseJson<{ event_id: number; before: Record<string, string | null>; after: Record<string, string | null> }>(
    audits[0].metadata_json,
  );
  expect(meta.event_id).toBe(state.eventId);
  expect(meta.before.talla_playera).toBe("M");
  expect(meta.after.talla_playera).toBe("XL");
  expect(meta.before.club_e2e).toBe("Club Inicial");
  expect(meta.after.club_e2e).toBe("Jaguares Running");

  // Updated confirmation went out with the QR pass inline + PDF.
  const mails = await confirmationRows(reg.id);
  expect(mails.length).toBeGreaterThanOrEqual(1);
  const last = mails[mails.length - 1];
  expect(last.status).toBe("sent");
  const attachments = parseJson<Array<{ content_type: string; inline: boolean; content_id: string | null }>>(
    last.attachments,
  );
  expect(attachments.filter((a) => a.inline && a.content_type === "image/png")).toHaveLength(1);
  expect(attachments.some((a) => !a.inline && a.content_type === "application/pdf")).toBe(true);
});

test.describe("API", () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== "desktop", "API checks run once");
  });

  test("server-side validation rejects bad answers and leaves data untouched", async ({ request }) => {
    const reg = await createGuestRegistration(request, "api-validate");
    const bad = [
      { talla_playera: "XXXL" },
      { talla_playera: "" },
      { anios_corriendo_e2e: "abc" },
      { club_e2e: "" },
      { campo_inexistente: "x" },
    ];
    for (const values of bad) {
      const res = await request.put(answersUrl(state.eventId, reg.id), { headers: staff, data: { values } });
      expect(res.status(), JSON.stringify(values)).toBe(400);
      const body = await res.json();
      expect(body.code).toBe("registration_answers_invalid");
      expect(Object.keys(body.field_errors)).toEqual(Object.keys(values));
    }
    const malformed = await request.put(answersUrl(state.eventId, reg.id), { headers: staff, data: { values: "nope" } });
    expect(malformed.status()).toBe(400);
    expect((await storedAnswer(reg.id, "talla_playera"))?.value_text).toBe("M");
    expect(await auditRows(reg.id)).toHaveLength(0);

    // No-op save: 200, nothing changed, no audit row, no email.
    const same = await request.put(answersUrl(state.eventId, reg.id), {
      headers: staff,
      data: { values: { talla_playera: "M" }, notify_athlete: true },
    });
    expect(await same.json()).toMatchObject({ ok: true, changed_keys: [], email_sent: false });
    expect(await auditRows(reg.id)).toHaveLength(0);
    expect(await confirmationRows(reg.id)).toHaveLength(0);

    // notify_athlete=false: saved + audited, no email.
    const quiet = await request.put(answersUrl(state.eventId, reg.id), {
      headers: staff,
      data: { values: { talla_playera: "L", anios_corriendo_e2e: "" }, notify_athlete: false },
    });
    expect(await quiet.json()).toMatchObject({ ok: true, changed_keys: ["talla_playera"], email_sent: false });
    expect(await auditRows(reg.id)).toHaveLength(1);
    expect(await confirmationRows(reg.id)).toHaveLength(0);
  });

  test("an organizer cannot edit another organizer's registration", async ({ request }) => {
    test.skip(!state.paid, "needs the paid fixture's organizer/event");
    const [other] = await queryRows("SELECT id FROM registrations WHERE event_id = ? LIMIT 1", [state.paid!.eventId]);
    test.skip(!other, "paid suite created no registration to probe");
    const otherId = Number(other.id);
    const before = await queryRows("SELECT field_id, value_text FROM registration_field_values WHERE registration_id = ?", [
      otherId,
    ]);
    const data = { values: { talla_playera: "XS" } };
    const viaOtherEvent = await request.put(answersUrl(state.paid!.eventId, otherId), { headers: staff, data });
    expect(viaOtherEvent.status()).toBe(404);
    const viaOwnEvent = await request.put(answersUrl(state.eventId, otherId), { headers: staff, data });
    expect(viaOwnEvent.status()).toBe(404);
    expect((await viaOwnEvent.json()).code).toBe("registration_not_found");
    expect(
      await queryRows("SELECT field_id, value_text FROM registration_field_values WHERE registration_id = ?", [otherId]),
    ).toEqual(before);
    expect(await auditRows(otherId)).toHaveLength(0);
  });

  test("admin can edit answers on any event", async ({ request }) => {
    test.skip(!state.tokens.admin, "no active admin session in seed");
    const reg = await createGuestRegistration(request, "api-admin");
    const res = await request.put(answersUrl(state.eventId, reg.id, "admin"), {
      headers: { Authorization: `Bearer ${state.tokens.admin}` },
      data: { values: { talla_playera: "S" }, notify_athlete: false },
    });
    expect(res.status(), await res.text()).toBe(200);
    const audits = await auditRows(reg.id);
    expect(audits.map((a) => a.actor_type)).toEqual(["admin"]);
  });

  test("unauthenticated / athlete tokens are refused", async ({ request }) => {
    const anon = await request.put(answersUrl(state.eventId, athleteRegId), { data: { values: {} } });
    expect(anon.status()).toBe(401);
    const athlete = await request.put(answersUrl(state.eventId, athleteRegId), {
      headers: { Authorization: `Bearer ${state.tokens.athleteAnswers}` },
      data: { values: { talla_playera: "XL" } },
    });
    expect([401, 403]).toContain(athlete.status());
    expect((await storedAnswer(athleteRegId, "talla_playera"))?.value_text).toBe("S");
  });

  test("athlete profile: a gender change that breaks an active women-only registration → 409", async ({ request }) => {
    const auth = { Authorization: `Bearer ${state.tokens.athleteAnswers}` };
    const me = (await (await request.get("/api/athlete/me", { headers: auth })).json()).athlete;
    const payload = {
      first_name: me.first_name,
      last_name: me.last_name,
      phone: me.phone ?? null,
      date_of_birth: String(me.date_of_birth).slice(0, 10),
      gender: me.gender,
      shirt_size: me.shirt_size ?? null,
      country: me.country ?? "MX",
      city: me.city ?? null,
      emergency_contact_name: me.emergency_contact_name ?? null,
      emergency_contact_phone: me.emergency_contact_phone ?? null,
    };
    const blocked = await request.patch("/api/athlete/me", { headers: auth, data: { ...payload, gender: "male" } });
    expect(blocked.status()).toBe(409);
    const body = await blocked.json();
    expect(body.code).toBe("profile_change_breaks_eligibility");
    expect(body.conflicts[0]).toMatchObject({
      registration_id: athleteRegId,
      category_name: "Femenil E2E",
      reason: "gender",
      gender_restriction: "female",
    });
    expect(body.error).toContain(state.eventTitle);
    const blockedDob = await request.patch("/api/athlete/me", {
      headers: auth,
      data: { ...payload, date_of_birth: "2020-01-01" },
    });
    expect(blockedDob.status()).toBe(409);
    expect((await blockedDob.json()).conflicts[0].reason).toBe("age");

    // Unrelated edits still work.
    const ok = await request.patch("/api/athlete/me", { headers: auth, data: { ...payload, city: "Tulum" } });
    expect(ok.status(), await ok.text()).toBe(200);
    const [row] = await queryRows("SELECT gender, city FROM athletes WHERE id = ?", [state.athleteAnswersId]);
    expect(row).toMatchObject({ gender: "female", city: "Tulum" });
  });
});

test("athlete sees answers read-only in Mi Triboo with name + category on the QR pass", async ({ page }) => {
  await signInAs(page, "athlete", state.tokens.athleteAnswers!);
  await page.goto(`/portal/registrations?qr=${athleteRegId}`);
  const dialog = page.getByRole("dialog").filter({ hasText: "Código QR de check-in" });
  // Portal loads registrations from the remote DB: allow a cold dev server.
  await expect(dialog).toBeVisible({ timeout: 20_000 });
  await expect(dialog.getByTestId("qr-dialog-identity")).toContainText("E2E Respuestas");
  await expect(dialog.getByTestId("qr-dialog-identity")).toContainText("Femenil E2E");
  const answers = dialog.getByTestId("qr-dialog-answers");
  await answers.scrollIntoViewIfNeeded();
  await expect(answers).toContainText("Talla de playera");
  await expect(answers).toContainText("¿Necesitas corregir algo? Contacta al organizador.");
  await expect(answers.getByRole("textbox")).toHaveCount(0);
  await expect(answers.getByRole("combobox")).toHaveCount(0);
});

test("athlete profile blocks a gender change that breaks an active registration", async ({ page }) => {
  await signInAs(page, "athlete", state.tokens.athleteAnswers!);
  await page.goto("/portal/profile");
  await expect(page.getByRole("combobox").filter({ hasText: "Femenino" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  // The profile form re-initializes once /athlete/me resolves — retry the Radix select until it sticks.
  await expect(async () => {
    const trigger = page.getByRole("combobox").filter({ hasText: /Femenino|Masculino/ }).first();
    if ((await trigger.textContent())?.includes("Masculino")) return;
    await trigger.click({ timeout: 3_000 });
    await page.getByRole("option", { name: "Masculino" }).click({ timeout: 3_000 });
    await expect(trigger).toHaveText(/Masculino/, { timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  const response = page.waitForResponse((r) => r.url().endsWith("/api/athlete/me") && r.request().method() === "PATCH");
  await page.getByRole("button", { name: /Guardar/ }).last().click();
  expect((await response).status()).toBe(409);
  await expect(page.getByText("No pudimos guardar este cambio").first()).toBeVisible();
  await expect(page.getByText(/Femenil E2E/).first()).toBeVisible();
  await expect(page.getByText(/Contacta al organizador del evento/).first()).toBeVisible();
  const [row] = await queryRows("SELECT gender FROM athletes WHERE id = ?", [state.athleteAnswersId]);
  expect(row.gender).toBe("female");
});
