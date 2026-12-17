/**
 * Editing a PUBLISHED event (test event only): organizer permission (locked banner vs live edits),
 * the change-impact modal (diff in event timezone, affected registrants, notify checkbox), audit
 * rows + queued athlete notices, every block rule (UI reason + server 409), the admin force path
 * and the super-admin-only organizer toggle. A dedicated category + confirmed registrant are
 * created here and removed in afterAll; event fields are restored after each change.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import type { RowDataPacket } from "mysql2/promise";
import { closeDb, queryRows } from "./support/db";
import { loadState, signInAs } from "./support/state";

test.describe.configure({ mode: "serial" });

const state = loadState();
const org = { Authorization: `Bearer ${state.tokens.organizer}`, "X-Auth-Realm": "staff" };
const admin = state.tokens.admin ? { Authorization: `Bearer ${state.tokens.admin}`, "X-Auth-Realm": "staff" } : null;
const plainAdmin = state.tokens.plainAdmin
  ? { Authorization: `Bearer ${state.tokens.plainAdmin}`, "X-Auth-Realm": "staff" }
  : null;
const eventUrl = `/api/organizer/events/${state.eventId}`;
const SHOTS = "/private/tmp/claude-501/-Users-felixgomez-Code-athlete-hub/02d01a99-ea68-4574-b288-85118dd6ce11/scratchpad/edit-modal";
const DAY = 86_400_000;
const utc = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace("T", " ");
const iso = (digits: string) => `${digits.replace(" ", "T")}.000Z`;

let original: Record<string, string | null>;
let categoryId = 0;
let registrationId = 0;
let athleteEmail = "";
let startMs = 0;

const setFlag = (on: boolean) =>
  queryRows("UPDATE organizers SET can_edit_published_events = ? WHERE id = ?", [on ? 1 : 0, state.organizerId]);

async function restoreEvent() {
  await queryRows(
    `UPDATE events SET title = ?, start_date = ?, end_date = ?, registration_closes_at = ?, status = 'published'
     WHERE id = ? AND organizer_id = ? AND title LIKE '%(Test Event)'`,
    [original.title, original.start_date, original.end_date, original.registration_closes_at, state.eventId, state.organizerId],
  );
}

async function currentBody(request: APIRequestContext) {
  const res = await request.get(eventUrl, { headers: org });
  expect(res.status()).toBe(200);
  return (await res.json()).event as Record<string, unknown>;
}

test.beforeAll(async () => {
  const [ev] = await queryRows<RowDataPacket>(
    `SELECT title, DATE_FORMAT(start_date, '%Y-%m-%d %H:%i:%s') AS start_date,
            DATE_FORMAT(end_date, '%Y-%m-%d %H:%i:%s') AS end_date,
            DATE_FORMAT(registration_closes_at, '%Y-%m-%d %H:%i:%s') AS registration_closes_at
     FROM events WHERE id = ?`,
    [state.eventId],
  );
  original = ev as unknown as Record<string, string | null>;
  startMs = Date.parse(iso(original.start_date!));

  // Athlete is 40 on the event start and turns 41 thirty days later (max_age 40 below).
  const birthday = new Date(startMs + 30 * DAY);
  const dob = `${birthday.getUTCFullYear() - 41}-${String(birthday.getUTCMonth() + 1).padStart(2, "0")}-${String(birthday.getUTCDate()).padStart(2, "0")}`;
  athleteEmail = `e2e-chg-${state.runId}@test.local`;
  await queryRows(
    `INSERT INTO athletes (public_uuid, email, email_verified_at, first_name, last_name, date_of_birth, gender, country, status, preferred_language)
     VALUES (?, ?, NOW(), 'E2E', 'Cambio', ?, 'female', 'MX', 'active', 'es')`,
    [crypto.randomUUID(), athleteEmail, dob],
  );
  const [ath] = await queryRows<RowDataPacket>("SELECT id FROM athletes WHERE email = ?", [athleteEmail]);
  await queryRows(
    `INSERT INTO event_categories (public_uuid, event_id, name, distance_km, price_cents, gender_restriction,
       min_age, max_age, sort_order, is_active, sold_count)
     VALUES (?, ?, 'Cambio E2E', 5, 30000, 'any', 18, 40, 99, 1, 1)`,
    [crypto.randomUUID(), state.eventId],
  );
  const [cat] = await queryRows<RowDataPacket>(
    "SELECT id FROM event_categories WHERE event_id = ? AND name = 'Cambio E2E'",
    [state.eventId],
  );
  categoryId = Number(cat.id);
  await queryRows(
    `INSERT INTO registrations (public_uuid, event_id, event_category_id, athlete_id, registration_number,
       qr_code_token, status, price_cents, total_cents)
     VALUES (?, ?, ?, ?, ?, ?, 'confirmed', 30000, 30000)`,
    [crypto.randomUUID(), state.eventId, categoryId, Number(ath.id), `CHG-${state.runId}`, crypto.randomBytes(16).toString("hex")],
  );
  const [reg] = await queryRows<RowDataPacket>(
    "SELECT id FROM registrations WHERE registration_number = ? AND event_id = ?",
    [`CHG-${state.runId}`, state.eventId],
  );
  registrationId = Number(reg.id);
  fs.mkdirSync(SHOTS, { recursive: true });
});

test.afterAll(async () => {
  await restoreEvent();
  await setFlag(false);
  await queryRows("DELETE FROM registrations WHERE id = ? AND event_id = ?", [registrationId, state.eventId]);
  await queryRows("DELETE FROM event_categories WHERE id = ? AND event_id = ?", [categoryId, state.eventId]);
  await queryRows("DELETE FROM athletes WHERE email = ?", [athleteEmail]);
  await closeDb();
});

test.describe("API", () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== "desktop", "API checks run once");
  });

  test("preview: start time change → diff, affected registrant, notify on by default", async ({ request }) => {
    await setFlag(true);
    const body = await currentBody(request);
    const res = await request.post(`${eventUrl}/change-impact`, {
      headers: org,
      data: { event: { ...body, start_date: iso(utc(startMs + 2 * 3_600_000)) } },
    });
    expect(res.status(), await res.text()).toBe(200);
    const impact = await res.json();
    expect(impact.changes.map((c: { field: string }) => c.field)).toEqual(["start_date"]);
    expect(impact.affected.confirmed).toBeGreaterThanOrEqual(1);
    expect(impact.affected.sample).toContain("E2E Cambio");
    expect(impact.notify_default).toBe(true);
    expect(impact.blocked).toEqual([]);
    expect(impact.timezone).toBe("America/Cancun");
  });

  test("every block rule answers 409 with its code (organizer cannot force)", async ({ request }) => {
    await setFlag(true);
    const body = await currentBody(request);
    const patchEvent = (data: Record<string, unknown>) =>
      request.patch(eventUrl, { headers: org, data: { ...body, ...data, force: true } });
    const codes = async (res: Awaited<ReturnType<typeof patchEvent>>) => {
      expect(res.status(), await res.text()).toBe(409);
      return ((await res.json()).blocked as Array<{ code: string }>).map((b) => b.code);
    };

    expect(await codes(await patchEvent({ start_date: iso(utc(Date.now() - DAY)) }))).toContain("event_start_in_past");
    // 5 days before the seeded registration close (now + 50 d) and the upcoming stages' close.
    const early = await codes(await patchEvent({ start_date: iso(utc(Date.now() + 45 * DAY)) }));
    expect(early).toEqual(
      expect.arrayContaining(["event_start_before_registration_close", "event_start_before_category_close"]),
    );
    // +60 days: the registrant turns 41 > max_age 40 — age is evaluated on the new start date.
    expect(await codes(await patchEvent({ start_date: iso(utc(startMs + 60 * DAY)) }))).toContain(
      "event_start_excludes_registrants",
    );

    const catUrl = `${eventUrl}/categories/${categoryId}`;
    const del = await request.delete(`${catUrl}?force=1`, { headers: org });
    expect(del.status()).toBe(409);
    expect((await del.json()).code).toBe("category_has_registrants");
    const deact = await request.patch(catUrl, { headers: org, data: { is_active: false } });
    expect((await deact.json()).code).toBe("category_has_registrants");
    const price = await request.patch(catUrl, { headers: org, data: { price_cents: 35000 } });
    expect(price.status()).toBe(409);
    expect((await price.json()).code).toBe("category_price_has_sales");
    const gender = await request.patch(catUrl, { headers: org, data: { gender_restriction: "male" } });
    expect(gender.status()).toBe(409);
    expect((await gender.json()).code).toBe("category_rules_exclude_registrants");

    const [ev] = await queryRows<RowDataPacket>(
      "SELECT DATE_FORMAT(start_date, '%Y-%m-%d %H:%i:%s') AS s FROM events WHERE id = ?",
      [state.eventId],
    );
    expect(ev.s).toBe(original.start_date);
    const [cat] = await queryRows<RowDataPacket>("SELECT is_active, price_cents FROM event_categories WHERE id = ?", [categoryId]);
    expect(cat).toMatchObject({ is_active: 1, price_cents: 30000 });
  });

  test("admin force overrides a block and the override is audited", async ({ request }) => {
    test.skip(!admin, "no admin session");
    const res = await request.patch(`/api/admin/events/${state.eventId}/categories/${categoryId}`, {
      headers: admin!,
      data: { is_active: false, force: true },
    });
    expect(res.status(), await res.text()).toBe(200);
    const [audit] = await queryRows<RowDataPacket>(
      `SELECT actor_type, metadata_json FROM audit_logs
       WHERE entity_type = 'event_category' AND entity_id = ? AND action = 'event_category.published_updated'
       ORDER BY id DESC LIMIT 1`,
      [categoryId],
    );
    const meta = typeof audit.metadata_json === "string" ? JSON.parse(audit.metadata_json) : audit.metadata_json;
    expect(audit.actor_type).toBe("admin");
    expect(meta.forced).toBe(true);
    expect(meta.forced_overrides[0].code).toBe("category_has_registrants");
    await queryRows("UPDATE event_categories SET is_active = 1 WHERE id = ?", [categoryId]);
  });

  test("organizer permission toggle: plain admin 403, super admin allowed (audited)", async ({ request }) => {
    test.skip(!plainAdmin || !admin, "admin sessions missing");
    const url = `/api/admin/organizers/${state.organizerId}`;
    const denied = await request.patch(url, { headers: plainAdmin!, data: { can_edit_published_events: true } });
    expect(denied.status()).toBe(403);
    expect((await denied.json()).code).toBe("super_admin_required");

    const ok = await request.patch(url, { headers: admin!, data: { can_edit_published_events: true } });
    expect(ok.status(), await ok.text()).toBe(200);
    expect(Number((await ok.json()).organizer.can_edit_published_events)).toBe(1);
    const [audit] = await queryRows<RowDataPacket>(
      `SELECT id FROM audit_logs WHERE action = 'organizer.can_edit_published_events' AND entity_id = ? ORDER BY id DESC LIMIT 1`,
      [state.organizerId],
    );
    expect(audit).toBeTruthy();
    await setFlag(false);
  });
});

async function openDetails(page: Page) {
  await signInAs(page, "organizer", state.tokens.organizer);
  await page.goto(`/staff/events/${state.eventId}/edit?tab=details`);
  await expect(page.locator("#title").filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
}

test.describe("UI", () => {
  test("permission off: friendly locked banner, read-only form, no save button", async ({ page }) => {
    await setFlag(false);
    await openDetails(page);
    const banner = page.getByTestId("published-edit-locked-banner").filter({ visible: true }).first();
    await expect(banner).toBeVisible();
    await expect(banner).toContainText("Evento publicado — solo lectura");
    await expect(page.locator("#title").filter({ visible: true }).first()).toBeDisabled();
    await expect(page.getByRole("button", { name: "Guardar cambios", exact: true }).filter({ visible: true })).toHaveCount(0);
  });

  test("permission on: time change → impact modal (diff, affected, notify) → saved live, audited, athletes notified", async ({ page }, info) => {
    await setFlag(true);
    try {
      await openDetails(page);
      await expect(page.getByTestId("published-edit-live-hint").filter({ visible: true }).first()).toBeVisible();
      const [ev] = await queryRows<RowDataPacket>(
        "SELECT DATE_FORMAT(start_date, '%Y-%m-%d %H:%i:%s') AS s FROM events WHERE id = ?",
        [state.eventId],
      );
      const cancunHour = new Date(Date.parse(iso(ev.s)) - 5 * 3_600_000).getUTCHours();
      const newHour = String((cancunHour + 2) % 24).padStart(2, "0");

      await page.locator("#start_date").filter({ visible: true }).first().click();
      const picker = page.getByRole("dialog").filter({ hasText: "Hora" }).last();
      await picker.getByRole("button", { name: newHour, exact: true }).click();
      await picker.getByRole("button", { name: ":00", exact: true }).click();
      await expect(picker).toBeHidden();
      await page.getByRole("button", { name: "Guardar cambios", exact: true }).filter({ visible: true }).first().click();

      const dialog = page.getByTestId("published-change-dialog");
      await expect(dialog).toBeVisible();
      await expect(dialog.getByTestId("published-change-diff")).toContainText("Inicio");
      await expect(dialog.getByTestId("published-change-diff")).toContainText(`${newHour}:00`);
      await expect(dialog.getByTestId("published-change-affected")).toContainText(/inscritos? confirmados?/);
      await dialog.getByRole("button", { name: "Ver nombres" }).click();
      await expect(dialog).toContainText("E2E Cambio");
      const notify = dialog.getByTestId("published-change-notify");
      await expect(notify).toBeChecked();
      await page.screenshot({ path: `${SHOTS}/modal-${info.project.name}.png` });

      const auditBefore = await queryRows<RowDataPacket>(
        "SELECT COALESCE(MAX(id), 0) AS id FROM audit_logs WHERE entity_type = 'event' AND entity_id = ?",
        [state.eventId],
      );
      await dialog.getByTestId("published-change-confirm").click();
      await expect(dialog).toBeHidden({ timeout: 20_000 });

      const [after] = await queryRows<RowDataPacket>("SELECT status FROM events WHERE id = ?", [state.eventId]);
      expect(after.status).toBe("published");
      const [audit] = await queryRows<RowDataPacket>(
        `SELECT id, action, metadata_json FROM audit_logs
         WHERE entity_type = 'event' AND entity_id = ? AND id > ? ORDER BY id DESC LIMIT 1`,
        [state.eventId, Number(auditBefore[0].id)],
      );
      expect(audit?.action).toBe("event.published_updated");
      const meta = typeof audit.metadata_json === "string" ? JSON.parse(audit.metadata_json) : audit.metadata_json;
      expect(meta.changes[0].field).toBe("start_date");
      expect(meta.notify_requested).toBe(true);
      expect(meta.notified_count).toBeGreaterThanOrEqual(1);
      const notices = await queryRows<RowDataPacket>(
        `SELECT status, subject FROM notification_queue
         WHERE to_address = ? AND JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.change_id')) = ?`,
        [athleteEmail, String(audit.id)],
      );
      expect(notices).toHaveLength(1);
      expect(String(notices[0].subject)).toContain("Aviso: cambios en");
    } finally {
      await restoreEvent();
    }
  });

  test("blocked category change: modal shows the reason and offers no save to organizers", async ({ page }, info) => {
    await setFlag(true);
    await signInAs(page, "organizer", state.tokens.organizer);
    await page.goto(`/staff/events/${state.eventId}/edit?tab=categories`);
    await page.getByRole("button", { name: "Editar Cambio E2E" }).filter({ visible: true }).first().click();
    await page.locator(`#cat-edit-${categoryId}-price`).filter({ visible: true }).first().fill("350");
    await page.getByRole("button", { name: "Guardar cambios", exact: true }).filter({ visible: true }).first().click();
    const dialog = page.getByTestId("published-change-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId("published-change-blocks")).toContainText("ya tiene ventas");
    await expect(dialog.getByTestId("published-change-confirm")).toHaveCount(0);
    await page.screenshot({ path: `${SHOTS}/modal-blocked-${info.project.name}.png` });
    await dialog.getByRole("button", { name: "Volver a editar" }).click();
    const [cat] = await queryRows<RowDataPacket>("SELECT price_cents FROM event_categories WHERE id = ?", [categoryId]);
    expect(Number(cat.price_cents)).toBe(30000);
  });

  test("super admin sees and flips the organizer toggle; plain admin does not see it", async ({ page }, info) => {
    test.skip(!state.tokens.admin || !state.tokens.plainAdmin, "admin sessions missing");
    await setFlag(false);
    await signInAs(page, "admin", state.tokens.admin!);
    await page.goto(`/staff/people?tab=organizers&organizerId=${state.organizerId}`);
    const card = page.getByTestId("organizer-published-edit-toggle");
    await expect(card).toBeVisible({ timeout: 30_000 });
    await card.getByRole("switch").click();
    await expect
      .poll(async () => {
        const [o] = await queryRows<RowDataPacket>("SELECT can_edit_published_events AS f FROM organizers WHERE id = ?", [state.organizerId]);
        return Number(o.f);
      })
      .toBe(1);
    await page.screenshot({ path: `${SHOTS}/super-admin-toggle-${info.project.name}.png` });
    await setFlag(false);

    const plain = await page.context().browser()!.newContext(info.project.use);
    const plainPage = await plain.newPage();
    await signInAs(plainPage, "admin", state.tokens.plainAdmin!);
    await plainPage.goto(`/staff/people?tab=organizers&organizerId=${state.organizerId}`);
    await expect(plainPage.getByText(/E2E Org/).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
    await expect(plainPage.getByTestId("organizer-published-edit-toggle")).toHaveCount(0);
    await plain.close();
  });
});
