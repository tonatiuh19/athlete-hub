/**
 * Event console › Estadísticas + the anonymous visit counter.
 * Runs on the seeded Raíces copy (state.eventId). Each project adds its own tagged registrations
 * (registration_number INS-…) and removes them, plus the visits it counted, in afterAll.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import { expect, test, type APIRequestContext } from "@playwright/test";
import type { RowDataPacket } from "mysql2/promise";
import { REAL_EVENT } from "./support/constants";
import { closeDb, execSql, queryRows } from "./support/db";
import { loadState, signInAs } from "./support/state";

const state = loadState();
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
const orgUrl = `/api/organizer/events/${state.eventId}/insights`;
const visitUrl = `/api/events/${state.eventSlug}/visit`;
const prefix = `INS-${state.runId}-`;

const setRole = (role: string) => execSql("UPDATE organizer_members SET role = ? WHERE id = ? AND organizer_id = ?", [role, state.memberId, state.organizerId]);
const setCity = (city: string | null) =>
  execSql("UPDATE athletes SET city = ? WHERE id IN (?) AND email LIKE '%@test.local'", [city, [state.athleteId, state.athleteUiId, state.athleteUiMobileId]]);
const clearVisits = () => execSql("DELETE FROM event_page_visits WHERE event_id = ?", [state.eventId]);
const visits = () =>
  queryRows<RowDataPacket>("SELECT source, campaign, visits FROM event_page_visits WHERE event_id = ? ORDER BY source, campaign", [state.eventId]);
const insights = async (request: APIRequestContext, query = "") => {
  const res = await request.get(orgUrl + query, { headers: bearer(state.tokens.organizer) });
  expect(res.status()).toBe(200);
  return res.json();
};

test.beforeAll(async () => {
  const rows: Array<[string, number, string, number]> = [
    ["10K · Preventa", 5, "confirmed", state.athleteId],
    ["10K · Preventa", 5, "confirmed", state.athleteUiId],
    ["10K · Regular", 1, "confirmed", state.athleteUiMobileId],
    ["Kids · Regular", 1, "confirmed", state.athleteId],
    ["10K · Regular", 1, "cancelled", state.athleteId],
  ];
  for (const [i, [cat, daysAgo, status, athlete]] of rows.entries()) {
    await execSql(
      `INSERT INTO registrations (public_uuid, event_id, event_category_id, athlete_id, registration_number, qr_code_token, status, price_cents, total_cents, source, created_at)
       VALUES (?,?,?,?,?,?,?,0,0,'admin', DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? DAY))`,
      [crypto.randomUUID(), state.eventId, state.categoryIds[cat], athlete, `${prefix}${i}`, crypto.randomBytes(16).toString("hex"), status, daysAgo],
    );
  }
  await setCity("Tulum");
  await clearVisits();
});

test.afterAll(async () => {
  await setRole("owner");
  await setCity(null);
  await execSql("DELETE FROM registrations WHERE event_id = ? AND registration_number LIKE ?", [state.eventId, `${prefix}%`]);
  await clearVisits();
  await closeDb();
});

test.describe("API", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop", "API checks run once"));

  test("totals, distance filter and no personal data", async ({ request }) => {
    const d = await insights(request);
    // Other specs may have registered runners on this event too: compare with the database.
    const db = await queryRows<RowDataPacket>(
      `SELECT COALESCE(c.price_group, c.name) AS label, COUNT(*) AS n FROM registrations r JOIN event_categories c ON c.id = r.event_category_id
       WHERE r.event_id = ? AND r.status = 'confirmed' AND r.deleted_at IS NULL GROUP BY label`, [state.eventId]);
    const inDb: Record<string, number> = Object.fromEntries(db.map((x) => [x.label, Number(x.n)]));
    const total = Object.values(inDb).reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThanOrEqual(4);
    expect(d.totals.confirmed).toBe(total);
    const g = Object.fromEntries(d.groups.map((x: { label: string; count: number }) => [x.label, x.count]));
    expect(g).toEqual({ "10K": 0, Kids: 0, "Medalla virtual": 0, ...inDb });
    expect(d.daily.reduce((s: number, x: { count: number }) => s + x.count, 0)).toBe(total);
    expect(d.stage_changes.map((s: { label: string }) => s.label)).toContain("Regular");
    const raw = JSON.stringify(d);
    expect(raw).not.toContain("@test.local");
    expect(raw).not.toContain(state.athleteEmail);

    const key = d.groups.find((x: { label: string }) => x.label === "10K").key;
    const only = await insights(request, `?group=${encodeURIComponent(key)}`);
    expect(only.group).toBe(key);
    expect(only.totals.confirmed).toBe(inDb["10K"]);
    expect((await insights(request, "?group=nope")).group).toBeNull();
  });

  test("who can read it", async ({ request }) => {
    const get = async (url: string, token?: string | null) => (await request.get(url, { headers: token ? bearer(token) : {} })).status();
    expect(await get(orgUrl)).toBe(401);
    expect([401, 403]).toContain(await get(orgUrl, state.tokens.athlete));
    expect(await get(`/api/organizer/events/${REAL_EVENT.id}/insights`, state.tokens.organizer)).toBe(404);
    if (state.tokens.admin) expect(await get(`/api/admin/events/${state.eventId}/insights`, state.tokens.admin)).toBe(200);
    try {
      for (const [role, status] of [["marketing", 200], ["finance", 200], ["organizer", 200], ["operations", 403], ["timing", 403], ["seller", 403], ["sponsor", 403]] as const) {
        await setRole(role);
        expect(await get(orgUrl, state.tokens.organizer), role).toBe(status);
      }
    } finally {
      await setRole("owner");
    }
  });

  test("visit endpoint: validates, ignores bots and unknown events, drops personal data", async ({ request }) => {
    await clearVisits();
    const post = (data: unknown, headers = {}, url = visitUrl) => request.post(url, { data: data as object, headers }).then((r) => r.status());
    expect(await post({ source: "evil" })).toBe(400);
    expect(await post({ source: "direct" }, { "user-agent": "facebookexternalhit/1.1" })).toBe(204);
    expect(await post({ source: "direct" }, {}, "/api/events/no-existe-e2e/visit")).toBe(204);
    expect(await visits()).toEqual([]);
    const human = { "user-agent": "Mozilla/5.0 (Macintosh) Chrome/140 Safari/537.36" };
    expect(await Promise.all([1, 2, 3].map(() => post({ source: "facebook", campaign: "Navidad" }, human)))).toEqual([204, 204, 204]);
    expect(await post({ source: "email", campaign: "ana@correo.com" }, human)).toBe(204);
    expect((await visits()).map((v) => [v.source, v.campaign, Number(v.visits)])).toEqual([["email", "", 1], ["facebook", "Navidad", 3]]);
    const d = await insights(request);
    expect(d.visits.total).toBe(4);
    expect(d.visits.since).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(d.visits.sources[0]).toEqual({ source: "facebook", visits: 3 });
    await clearVisits();
  });
});

test("visit counter: once per session, with source and campaign; staff is not counted", async ({ page, browser }) => {
  await clearVisits();
  const url = `/events/${state.eventSlug}`;
  const counted = page.waitForResponse((r) => r.url().endsWith("/visit"));
  await page.goto(`${url}?utm_source=instagram&utm_campaign=Verano`);
  expect((await counted).status()).toBe(204);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await page.waitForTimeout(1500);
  expect((await visits()).map((v) => [v.source, v.campaign, Number(v.visits)])).toEqual([["instagram", "Verano", 1]]);

  const staff = await browser.newContext();
  const p2 = await staff.newPage();
  let called = false;
  p2.on("request", (r) => { if (r.url().endsWith("/visit")) called = true; });
  await signInAs(p2, "organizer", state.tokens.organizer);
  await p2.goto(`${url}?tsrc=whatsapp`);
  await expect(p2.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await expect(p2).not.toHaveURL(/tsrc/);
  await p2.waitForTimeout(1000);
  expect(called).toBe(false);
  await staff.close();
});

test("page: numbers match the API, filter, table, CSV, visits, no overflow", async ({ page, request }) => {
  await clearVisits();
  const api = await insights(request);
  const all = String(api.totals.confirmed);
  const only10k = String(api.groups.find((g: { label: string }) => g.label === "10K").count);
  const roo = api.states.find((x: { code: string }) => x.code === "ROO").count;
  const confirmed = page.getByTestId("insights-kpi-confirmed").locator("> div").nth(1);
  await signInAs(page, "organizer", state.tokens.organizer);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`/staff/events/${state.eventId}/insights`);
  await expect(confirmed).toHaveText(all, { timeout: 30_000 });
  await expect(page.getByTestId("insights-visits-empty")).toBeVisible();
  await expect(page.getByTestId("insights-section-sponsors")).toHaveCount(0);
  await expect(page.getByTestId("insights-content")).not.toContainText(/[Ss]tripe|staffPortal\.|undefined|NaN/);

  // Daily view + table + CSV of the same chart.
  await page.getByTestId("insights-sales").getByRole("radio", { name: "Por día" }).click();
  await expect(page.getByTestId("insights-sales").getByText("Kids", { exact: true })).toBeVisible();
  await page.getByTestId("insights-sales-table-toggle").click();
  await expect(page.getByTestId("insights-sales-table").getByRole("row").last()).toContainText(all);
  const download = page.waitForEvent("download");
  await page.getByTestId("insights-sales-csv").click();
  const csv = fs.readFileSync((await (await download).path())!, "utf8");
  expect(csv.startsWith("\uFEFFDía,10K,Kids")).toBe(true);
  expect(csv.trim().split("\n").pop()!.split(",").pop()).toBe(all);

  // Filter lives in the URL and survives a reload.
  await page.getByTestId("insights-filter").getByRole("button", { name: "10K" }).click();
  await expect(page).toHaveURL(/distancia=/);
  await expect(confirmed).toHaveText(only10k);
  await page.reload();
  await expect(confirmed).toHaveText(only10k, { timeout: 30_000 });
  await page.getByTestId("insights-filter").getByRole("button", { name: "Todas" }).click();
  await expect(confirmed).toHaveText(all);

  // A visit shows up after refreshing.
  await request.post(visitUrl, { data: { source: "whatsapp" }, headers: { "user-agent": "Mozilla/5.0 Chrome/140" } });
  await page.getByRole("button", { name: "Actualizar", exact: true }).click();
  await expect(page.getByTestId("insights-visits-sources")).toContainText("WhatsApp");
  await expect(page.getByTestId("funnel-visits")).toContainText("1");

  await page.locator('[data-state="ROO"]').click();
  await expect(page.getByTestId("state-readout")).toContainText(`Quintana Roo: ${roo} corredores`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test("a failed load offers a retry that works", async ({ page }) => {
  await signInAs(page, "organizer", state.tokens.organizer);
  let fail = true;
  await page.route("**/insights", (r) => (fail && r.request().url().includes("/api/") ? r.fulfill({ status: 500, json: { error: "x" } }) : r.continue()));
  await page.goto(`/staff/events/${state.eventId}/insights`);
  await expect(page.getByTestId("insights-error")).toBeVisible({ timeout: 30_000 });
  fail = false;
  await page.getByTestId("insights-error").getByRole("button").click();
  await expect(page.getByTestId("insights-content")).toBeVisible();
});
