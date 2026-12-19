/**
 * Runner identity (REG-2626267-00021): a runner typed in by someone else must use THEIR OWN email.
 * Free single-distance fixture (state.distance.single, "10K · Regular", min age 14) + per-project
 * identity athletes (state.distance.identity[project]: buyer, other = "Otra Persona", 1985-07-20).
 *
 *   UI (athlete wizard): buyer's email → inline warning + blocked; "Yo administro su inscripción"
 *     unblocks → separate managed runner (internal email, no claim, buyer holds QR); another
 *     person's email → server error on review with "Corregir datos de …" → fixed → own account;
 *     minor without email → auto-managed.
 *   BE (same rules without the UI): codes, normalization, managed fallback, same-person linking.
 *   Staff UI + organizer/admin API: same rules for "Agregar inscripción"; staff never see the
 *     internal address ("Administrado por el comprador").
 * Managed runners' last names carry E2E<runId> so teardown sweeps them.
 */
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import type { RowDataPacket } from "mysql2/promise";
import { closeDb, queryRows } from "./support/db";
import { loadState, signInAs } from "./support/state";

const state = loadState();
const fixture = state.distance;
const identity = fixture?.identity;
const tag = `E2E${state.runId}`;
const MANAGED_RE = /^runner\+[0-9a-f-]+@managed\.triboosport\.invalid$/;

test.skip(!fixture || !identity, "state has no identity fixture (re-run global setup)");
test.afterAll(async () => {
  await closeDb();
});

function who(project: string) {
  return identity![project === "mobile" ? "mobile" : "desktop"];
}

type RegRow = RowDataPacket & {
  id: number;
  athlete_id: number;
  purchaser_athlete_id: number | null;
  guest_claim_token: string | null;
  email: string;
  first_name: string;
  last_name: string;
};

async function registrationsByRunnerName(lastName: string) {
  return queryRows<RegRow>(
    `SELECT r.id, r.athlete_id, r.purchaser_athlete_id, r.guest_claim_token,
            a.email, a.first_name, a.last_name
       FROM registrations r JOIN athletes a ON a.id = r.athlete_id
      WHERE r.event_id = ? AND a.last_name = ? AND r.status = 'confirmed'`,
    [fixture!.single.eventId, lastName],
  );
}

// ── athlete wizard helpers ─────────────────────────────────────────────────────────────────────
async function openGroupWizard(page: Page) {
  await page.goto(`/events/${fixture!.single.eventSlug}`);
  await expect(page.getByRole("heading", { name: fixture!.single.eventTitle }).first()).toBeVisible();
  await page.getByRole("tab", { name: "Precios" }).click();
  await page.getByRole("button", { name: "Inscribir a mi familia / grupo" }).filter({ visible: true }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  // One person, not me: each test registers only the typed runner.
  const includeMe = dialog.getByRole("checkbox", { name: "Incluirme en este pedido" });
  if ((await includeMe.count()) > 0 && (await includeMe.isChecked())) await includeMe.click();
  await dialog.getByRole("button", { name: "Una persona menos" }).click();
  await dialog.getByRole("button", { name: "Continuar", exact: true }).click();
  return dialog;
}

async function pickCategory(page: Page, dialog: Locator) {
  await dialog.getByRole("combobox").last().click();
  await page.getByRole("option", { name: /^10K · Regular/ }).click();
}

async function pickBirthDate(page: Page, dialog: Locator, year?: string) {
  await dialog.locator("[id$='-dob']").first().click();
  if (year) {
    // Calendar caption dropdowns (month, year) — native selects.
    const selects = page.locator("select").filter({ visible: true });
    await selects.last().selectOption(year);
  }
  await page.getByRole("gridcell").getByRole("button", { name: /\b15\b/ }).first().click();
}

async function fillGuest(
  page: Page,
  dialog: Locator,
  g: { first: string; last: string; email: string; year?: string; gender?: "Femenino" | "Masculino" },
) {
  await dialog.locator("[id$='-first-name']").first().fill(g.first);
  await dialog.locator("[id$='-last-name']").first().fill(g.last);
  await dialog.locator("[id$='-email']").first().fill(g.email);
  await pickBirthDate(page, dialog, g.year);
  await dialog.getByRole("radio", { name: g.gender ?? "Masculino" }).or(dialog.getByRole("button", { name: g.gender ?? "Masculino", exact: true })).first().click();
  await pickCategory(page, dialog);
}

async function confirmFree(dialog: Locator) {
  await dialog.getByRole("button", { name: "Continuar", exact: true }).click();
  await dialog.getByRole("button", { name: "Confirmar inscripción" }).click();
  await expect(dialog.getByText(/¡Inscripción grupal confirmada!|¡Estás inscrito!/)).toBeVisible({ timeout: 30_000 });
}

test.describe.serial("athlete wizard", () => {
  test.beforeEach(async ({ page }, info) => {
    await signInAs(page, "athlete", who(info.project.name).buyer.token);
  });

  test("buyer's own email: inline warning blocks; 'Yo administro' unblocks → separate managed runner", async ({ page }, info) => {
    const { buyer } = who(info.project.name);
    const last = `Misael ${tag} ${info.project.name}`;
    const dialog = await openGroupWizard(page);
    await fillGuest(page, dialog, { first: "MISAEL", last, email: buyer.email.toUpperCase() });

    const warning = dialog.getByRole("alert").filter({ hasText: "Este correo es tuyo" });
    await expect(warning).toBeVisible();
    const review = dialog.getByRole("button", { name: "Revisar pedido" });
    await expect(review).toBeDisabled();
    await expect(dialog.locator("[id$='-email']").first()).toHaveAttribute("aria-invalid", "true");

    await dialog.getByRole("checkbox", { name: /Yo administro su inscripción/ }).click();
    await expect(warning).toHaveCount(0);
    await expect(dialog.getByText("Correo del corredor (opcional)")).toBeVisible();
    await expect(review).toBeEnabled();
    await review.click();
    await confirmFree(dialog);

    const regs = await registrationsByRunnerName(last);
    expect(regs).toHaveLength(1);
    const [r] = regs;
    expect(r.athlete_id).not.toBe(buyer.id);
    expect(r.purchaser_athlete_id).toBe(buyer.id);
    expect(r.guest_claim_token).toBeNull();
    expect(r.email).toMatch(MANAGED_RE);
    expect(r.first_name).toBe("MISAEL");
    // The buyer keeps no registration of their own (the bug put the runner on the buyer).
    const own = await queryRows(
      "SELECT id FROM registrations WHERE event_id = ? AND athlete_id = ? AND status = 'confirmed'",
      [fixture!.single.eventId, buyer.id],
    );
    expect(own).toHaveLength(0);
    // Nothing is ever queued to the internal address.
    const mails = await queryRows("SELECT id FROM notification_queue WHERE to_address = ?", [r.email]);
    expect(mails).toHaveLength(0);
  });

  test("another person's email: review shows the server error + 'Corregir datos' → fixed email registers", async ({ page }, info) => {
    const { other } = who(info.project.name);
    const last = `Claudia ${tag} ${info.project.name}`;
    const ownEmail = `e2e-ident-own-${info.project.name}-${state.runId}@test.local`;
    const dialog = await openGroupWizard(page);
    await fillGuest(page, dialog, { first: "Claudia", last, email: other.email, gender: "Femenino" });
    // The client can't know whose account it is: no inline warning, the server decides.
    await expect(dialog.getByRole("alert").filter({ hasText: "Este correo es tuyo" })).toHaveCount(0);
    await dialog.getByRole("button", { name: "Revisar pedido" }).click();
    await dialog.getByRole("button", { name: "Continuar", exact: true }).click();

    const card = dialog.getByRole("alert").filter({ hasText: "pertenece a la cuenta de otra persona" });
    await expect(card).toBeVisible({ timeout: 20_000 });
    await expect(card).toContainText(`Claudia ${last}`);
    await card.getByRole("button", { name: /^Corregir datos de / }).click();

    const email = dialog.locator("[id$='-email']").first();
    await expect(email).toHaveValue(other.email);
    await email.fill(ownEmail);
    await dialog.getByRole("button", { name: "Revisar pedido" }).click();
    await confirmFree(dialog);

    const regs = await registrationsByRunnerName(last);
    expect(regs).toHaveLength(1);
    expect(regs[0].athlete_id).not.toBe(other.id);
    expect(regs[0].email).toBe(ownEmail);
    expect(regs[0].guest_claim_token).toBeTruthy();
    // The other person's account got nothing.
    const theirs = await queryRows(
      "SELECT id FROM registrations WHERE event_id = ? AND athlete_id = ?",
      [fixture!.single.eventId, other.id],
    );
    expect(theirs).toHaveLength(0);
  });

  test("minor without email: 'Yo administro' is on and locked → managed runner", async ({ page }, info) => {
    const last = `Kid ${tag} ${info.project.name}`;
    const dialog = await openGroupWizard(page);
    await dialog.locator("[id$='-first-name']").first().fill("Hijo");
    await dialog.locator("[id$='-last-name']").first().fill(last);
    await pickBirthDate(page, dialog, "2012");
    await dialog.getByRole("radio", { name: "Masculino" }).or(dialog.getByRole("button", { name: "Masculino", exact: true })).first().click();
    const managed = dialog.getByRole("checkbox", { name: /Yo administro su inscripción/ });
    await expect(managed).toBeChecked();
    await expect(managed).toBeDisabled();
    await expect(dialog.getByText("Correo del corredor (opcional)")).toBeVisible();
    await dialog.locator("[id$='-guardian']").first().fill("Padre");
    await pickCategory(page, dialog);
    await dialog.getByRole("button", { name: "Revisar pedido" }).click();
    await confirmFree(dialog);

    const regs = await registrationsByRunnerName(last);
    expect(regs).toHaveLength(1);
    expect(regs[0].email).toMatch(MANAGED_RE);
    expect(regs[0].guest_claim_token).toBeNull();
  });
});

// ── backend without the UI ─────────────────────────────────────────────────────────────────────
test.describe("checkout API (no UI guard)", () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== "desktop", "API rules run once");
  });
  const url = () => `/api/events/${fixture!.single.eventSlug}/register/checkout`;
  const line = (email: string, extra: Record<string, unknown> = {}) => ({
    lineId: crypto.randomUUID(),
    participantType: "guest",
    categoryId: fixture!.single.categoryIds["10K · Regular"],
    fieldValues: {},
    guest: { firstName: "Api", lastName: `Runner ${tag}`, email, dateOfBirth: "1990-02-02", gender: "male" },
    ...extra,
  });
  const post = (request: APIRequestContext, lineItems: unknown[]) =>
    request.post(url(), {
      headers: { Authorization: `Bearer ${who("desktop").buyer.token}` },
      data: { idempotencyKey: crypto.randomUUID(), lineItems },
    });

  test("buyer's email (any case / spaces) → 409 guest_email_is_purchaser with lineId", async ({ request }) => {
    const l = line(`  ${who("desktop").buyer.email.toUpperCase()} `);
    const res = await post(request, [l]);
    expect(res.status()).toBe(409);
    const body = await res.json();
    expect(body).toMatchObject({ code: "guest_email_is_purchaser", lineId: l.lineId });
  });

  test("another person's email → 409; managed → 200 with a separate profile (never their account)", async ({ request }) => {
    const { other } = who("desktop");
    const blocked = await post(request, [line(other.email)]);
    expect(blocked.status()).toBe(409);
    expect((await blocked.json()).code).toBe("guest_email_belongs_to_other_person");

    const ok = await post(request, [line(other.email, { managedByPurchaser: true })]);
    expect(ok.status(), await ok.text()).toBe(200);
    const body = await ok.json();
    const resolved = body.lineItems?.[0]?.resolvedAthleteId;
    if (resolved != null) expect(Number(resolved)).not.toBe(other.id);
  });

  test("the real owner typed with accents / other case / word order links to their account", async ({ request }) => {
    const { other } = who("desktop");
    const res = await post(request, [
      {
        ...line(other.email),
        guest: { firstName: "OTRA", lastName: "persóna desktop", email: other.email, dateOfBirth: "1985-07-20", gender: "female" },
      },
    ]);
    expect(res.status(), await res.text()).toBe(200);
    const resolved = (await res.json()).lineItems?.[0]?.resolvedAthleteId;
    if (resolved != null) expect(Number(resolved)).toBe(other.id);
  });

  test("no email: adult not managed → 400 guest_email_required; the same two emails → duplicate", async ({ request }) => {
    const noEmail = await post(request, [line("")]);
    expect(noEmail.status()).toBe(400);
    expect((await noEmail.json()).code).toBe("guest_email_required");

    const dupEmail = `e2e-ident-dup-${state.runId}@test.local`;
    const dup = await post(request, [line(dupEmail), line(dupEmail.toUpperCase())]);
    expect(dup.status()).toBe(400);
    expect((await dup.json()).code).toBe("duplicate_participant");
  });
});

// ── staff / admin ──────────────────────────────────────────────────────────────────────────────
test.describe("staff 'Agregar inscripción'", () => {
  const hub = (realm: "organizer" | "admin") => `/api/${realm}/events/${fixture!.single.eventId}/registrations`;
  const body = (email: string, extra: Record<string, unknown> = {}) => ({
    event_category_id: fixture!.single.categoryIds["10K · Regular"],
    athlete_email: email,
    create_guest: true,
    guest_first_name: "Staff",
    guest_last_name: `Runner ${tag}`,
    guest_date_of_birth: "1991-03-03",
    guest_gender: "male",
    purchaser_email: who("desktop").buyer.email,
    comp: true,
    waiver_waived: true,
    ...extra,
  });

  test("API (organizer + admin): buyer's / other person's email blocked; managed without email works", async ({ request }, info) => {
    test.skip(info.project.name !== "desktop", "API rules run once");
    const realms: Array<["organizer" | "admin", string | null]> = [
      ["organizer", state.tokens.organizer],
      ["admin", state.tokens.admin],
    ];
    for (const [realm, token] of realms) {
      if (!token) continue;
      const headers = { Authorization: `Bearer ${token}` };
      const mine = await request.post(hub(realm), { headers, data: body(who("desktop").buyer.email) });
      expect(mine.status(), `${realm}: ${await mine.text()}`).toBe(409);
      expect((await mine.json()).code).toBe("guest_email_is_purchaser");

      const theirs = await request.post(hub(realm), { headers, data: body(who("desktop").other.email) });
      expect(theirs.status(), realm).toBe(409);
      expect((await theirs.json()).code).toBe("guest_email_belongs_to_other_person");

      const noEmail = await request.post(hub(realm), { headers, data: body("") });
      expect(noEmail.status(), realm).toBe(400);
      expect((await noEmail.json()).code).toBe("guest_email_required");

      const last = `Managed ${realm} ${tag}`;
      const managed = await request.post(hub(realm), {
        headers,
        data: body("", { managed_by_purchaser: true, guest_last_name: last }),
      });
      expect(managed.status(), `${realm}: ${await managed.text()}`).toBe(201);
      const regs = await registrationsByRunnerName(last);
      expect(regs).toHaveLength(1);
      expect(regs[0].email).toMatch(MANAGED_RE);
      expect(regs[0].purchaser_athlete_id).toBe(who("desktop").buyer.id);
      expect(regs[0].guest_claim_token).toBeNull();
    }
  });

  test("UI: buyer's email warns + blocks submit; managed creates the runner; list shows 'Administrado por el comprador'", async ({ page }, info) => {
    const { buyer } = who(info.project.name);
    const last = `StaffUI ${tag} ${info.project.name}`;
    await signInAs(page, "organizer", state.tokens.organizer);
    await page.goto(`/staff/events/${fixture!.single.eventId}/ops`);
    await page.getByRole("button", { name: "Agregar inscripción" }).filter({ visible: true }).first().click();
    const dialog = page.getByRole("dialog").filter({ hasText: "Inscripción manual" });
    await expect(dialog).toBeVisible();

    await dialog.locator("#athlete_email").fill(buyer.email);
    await dialog.getByRole("checkbox", { name: "Crear atleta invitado" }).click();
    await dialog.locator("#manual-guest-first").fill("Staff");
    await dialog.locator("#manual-guest-last").fill(last);
    await dialog.locator("#manual-guest-dob").fill("1991-03-03");
    await dialog.getByRole("radio", { name: "Masculino" }).or(dialog.getByRole("button", { name: "Masculino", exact: true })).first().click();
    await dialog.locator("#manual-purchaser-email").fill(buyer.email);
    await dialog.locator("#category").click();
    await page.getByRole("option", { name: /^10K · Regular/ }).click();
    const waiver = dialog.getByRole("checkbox", { name: /responsiva queda exenta/ });
    if (await waiver.isVisible().catch(() => false)) await waiver.click();

    const warning = dialog.getByRole("alert").filter({ hasText: "Es el correo del comprador" });
    await expect(warning).toBeVisible();
    const submit = dialog.getByRole("button", { name: "Crear inscripción" });
    await expect(submit).toBeDisabled();

    await dialog.getByRole("checkbox", { name: /El comprador administra su inscripción/ }).click();
    await expect(warning).toHaveCount(0);
    await expect(dialog.getByText("Correo del corredor (opcional)")).toBeVisible();
    await dialog.locator("#athlete_email").fill("");
    await expect(submit).toBeEnabled();
    await submit.click();
    await expect(dialog).toHaveCount(0, { timeout: 20_000 });

    const regs = await registrationsByRunnerName(last);
    expect(regs).toHaveLength(1);
    expect(regs[0].email).toMatch(MANAGED_RE);
    expect(regs[0].purchaser_athlete_id).toBe(buyer.id);

    // Detail sheet (desktop + mobile; the mobile list card shows no email at all).
    const search = page.getByPlaceholder(/Buscar/).filter({ visible: true }).first();
    await search.fill(last);
    const sheet = page.getByRole("dialog").filter({ hasText: "Detalle de inscripción" });
    await expect(async () => {
      await page.getByText(last).filter({ visible: true }).first().click({ timeout: 5_000 });
      await expect(sheet).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 30_000 });
    await expect(sheet.getByText("Administrado por el comprador").first()).toBeVisible();
    await expect(page.getByText(/managed\.triboosport\.invalid/)).toHaveCount(0);
  });

  test("UI: another person's email shows the translated server error", async ({ page }, info) => {
    const { buyer, other } = who(info.project.name);
    await signInAs(page, "organizer", state.tokens.organizer);
    await page.goto(`/staff/events/${fixture!.single.eventId}/ops`);
    await page.getByRole("button", { name: "Agregar inscripción" }).filter({ visible: true }).first().click();
    const dialog = page.getByRole("dialog").filter({ hasText: "Inscripción manual" });
    await dialog.locator("#athlete_email").fill(other.email);
    await dialog.getByRole("checkbox", { name: "Crear atleta invitado" }).click();
    await dialog.locator("#manual-guest-first").fill("Claudia");
    await dialog.locator("#manual-guest-last").fill(`Error ${tag}`);
    await dialog.locator("#manual-guest-dob").fill("1981-09-25");
    await dialog.getByRole("radio", { name: "Femenino" }).or(dialog.getByRole("button", { name: "Femenino", exact: true })).first().click();
    await dialog.locator("#manual-purchaser-email").fill(buyer.email);
    await dialog.locator("#category").click();
    await page.getByRole("option", { name: /^10K · Regular/ }).click();
    const waiver = dialog.getByRole("checkbox", { name: /responsiva queda exenta/ });
    if (await waiver.isVisible().catch(() => false)) await waiver.click();
    await dialog.getByRole("button", { name: "Crear inscripción" }).click();
    await expect(dialog.getByText(/pertenece a la cuenta de otra persona/)).toBeVisible({ timeout: 20_000 });
  });
});
