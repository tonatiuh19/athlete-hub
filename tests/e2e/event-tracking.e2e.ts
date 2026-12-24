/**
 * Organizer marketing trackers (Meta Pixel + CAPI, GA4, TikTok, Google Ads) — "Marketing y
 * seguimiento" in the event console.
 *
 * Fixture: the FREE single-distance event (state.distance.single) + the multi-distance event as a
 * "no trackers" control. Every tracker host is stubbed (empty script) so nothing reaches Meta /
 * Google / TikTok; the page's own queues (fbq.queue, dataLayer, ttq) and the in-page
 * window.__tribooTracking log are inspected instead. The dev server is not production, so
 * server-side conversions run in dry-run mode.
 *
 *   API  (organizer + admin): validation (no code can be stored), write-only tokens, public page
 *        gets IDs only, admin kill switch, on/off switch, test endpoint, context endpoint.
 *   UI   organizer: nav item, inline validation, save, masked token, remove token.
 *   UI   public page: scripts + PageView/ViewContent per pixel, no automatic Meta config, no
 *        personal data, trackers stop after leaving the page, untracked event loads nothing.
 *   UI   checkout (group wizard, free): InitiateCheckout + CompleteRegistration with dedup ids.
 * afterAll clears the settings so other specs never load trackers.
 */
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { closeDb, queryRows } from "./support/db";
import { loadState, signInAs } from "./support/state";

const state = loadState();
const fixture = state.distance;
const identity = fixture?.identity;
const tag = `E2E${state.runId}`;

const IDS = {
  metaPixelId: "123456789012345",
  ga4MeasurementId: "G-E2ETEST123",
  tiktokPixelId: "CE2ETESTPIXEL12345",
  googleAdsConversionId: "AW-123456789",
  googleAdsConversionLabel: "E2eLabel_01",
};
const META_TOKEN = `EAAE2E${"x".repeat(40)}META9876`;
const TIKTOK_TOKEN = `tt${"y".repeat(36)}TT4321`;
const TRACKER_HOSTS = [/connect\.facebook\.net/, /googletagmanager\.com/, /analytics\.tiktok\.com/, /google-analytics\.com/, /facebook\.com\/tr/];

test.skip(!fixture || !identity, "state has no distance/identity fixture (re-run global setup)");

const orgPath = () => `/api/organizer/events/${fixture!.single.eventId}/tracking`;
const adminPath = () => `/api/admin/events/${fixture!.single.eventId}/tracking`;
const orgHeaders = () => ({ Authorization: `Bearer ${state.tokens.organizer}` });
const adminHeaders = () => ({ Authorization: `Bearer ${state.tokens.admin}` });

async function resetTracking(request: APIRequestContext) {
  if (state.tokens.admin) {
    await request.put(`${adminPath()}/lock`, { headers: adminHeaders(), data: { disabled: false } });
  }
  await request.put(orgPath(), {
    headers: orgHeaders(),
    data: {
      isEnabled: true,
      metaPixelId: null,
      metaCapiToken: null,
      ga4MeasurementId: null,
      tiktokPixelId: null,
      tiktokAccessToken: null,
      googleAdsConversionId: null,
      googleAdsConversionLabel: null,
    },
  });
}

async function configureAll(request: APIRequestContext) {
  const res = await request.put(orgPath(), {
    headers: orgHeaders(),
    data: { isEnabled: true, ...IDS, metaCapiToken: META_TOKEN, tiktokAccessToken: TIKTOK_TOKEN },
  });
  expect(res.status()).toBe(200);
  return res;
}

/** Stub every tracker host and record what the page asked for. */
async function stubTrackers(page: Page) {
  const hits: string[] = [];
  await page.route(
    (url) => TRACKER_HOSTS.some((re) => re.test(url.href)),
    (route) => {
      hits.push(route.request().url());
      return route.fulfill({ status: 200, contentType: "application/javascript", body: "/* stubbed tracker */" });
    },
  );
  return hits;
}

type Logged = { provider: string; id: string; name: string; params: Record<string, unknown> };
const trackLog = (page: Page) => page.evaluate(() => ((window as unknown as { __tribooTracking?: unknown[] }).__tribooTracking ?? []) as Logged[]);

test.afterAll(async ({ request }) => {
  await resetTracking(request);
  await closeDb();
});

// ── API ────────────────────────────────────────────────────────────────────────────────────────
test.describe.serial("tracking API", () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== "desktop", "API rules run once");
  });
  test.beforeAll(async ({ request }) => {
    await resetTracking(request);
  });

  test("auth: anonymous 401, athlete rejected, organizer + admin read defaults", async ({ request }) => {
    expect((await request.get(orgPath())).status()).toBe(401);
    const athlete = await request.get(orgPath(), { headers: { Authorization: `Bearer ${identity!.desktop.buyer.token}` } });
    expect([401, 403]).toContain(athlete.status());
    const org = await request.get(orgPath(), { headers: orgHeaders() });
    expect(org.status()).toBe(200);
    expect(await org.json()).toMatchObject({
      eventId: fixture!.single.eventId,
      isEnabled: true,
      metaPixelId: null,
      metaCapiTokenConfigured: false,
      adminDisabled: false,
    });
    if (state.tokens.admin) {
      expect((await request.get(adminPath(), { headers: adminHeaders() })).status()).toBe(200);
    }
  });

  test("validation: scripts / malformed IDs / bad tokens are rejected with the field", async ({ request }) => {
    const bad: Array<[string, unknown]> = [
      ["metaPixelId", "<script>alert(1)</script>"],
      ["metaPixelId", "12345"],
      ["ga4MeasurementId", "UA-12345-1"],
      ["ga4MeasurementId", "G-ABC\"onload=1"],
      ["tiktokPixelId", "abc def"],
      ["googleAdsConversionId", "AW-abc"],
      ["googleAdsConversionLabel", "lbl/../x"],
      ["metaCapiToken", "short"],
      ["metaCapiToken", "has spaces in the token value 1234567890"],
      ["isEnabled", "yes"],
    ];
    for (const [field, value] of bad) {
      const res = await request.put(orgPath(), { headers: orgHeaders(), data: { [field]: value } });
      expect(res.status(), `${field}=${String(value)}`).toBe(400);
      expect(await res.json()).toMatchObject({ code: "invalid_tracking_id", field });
    }
    const rows = await queryRows("SELECT meta_pixel_id, ga4_measurement_id FROM event_tracking_settings WHERE event_id = ?", [fixture!.single.eventId]);
    for (const r of rows) {
      expect(r.meta_pixel_id).toBeNull();
      expect(r.ga4_measurement_id).toBeNull();
    }
  });

  test("save: IDs normalized, tokens encrypted + write-only, public page gets IDs only", async ({ request }) => {
    const res = await request.put(orgPath(), {
      headers: orgHeaders(),
      data: {
        ...IDS,
        ga4MeasurementId: ` ${IDS.ga4MeasurementId.toLowerCase()} `,
        metaCapiToken: META_TOKEN,
        tiktokAccessToken: TIKTOK_TOKEN,
      },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      ...IDS,
      metaCapiTokenConfigured: true,
      metaCapiTokenLast4: "9876",
      tiktokAccessTokenConfigured: true,
      tiktokAccessTokenLast4: "4321",
    });
    const raw = JSON.stringify(body);
    expect(raw).not.toContain(META_TOKEN);
    expect(raw).not.toContain(TIKTOK_TOKEN);

    const [row] = await queryRows(
      "SELECT meta_capi_token_enc, tiktok_access_token_enc FROM event_tracking_settings WHERE event_id = ?",
      [fixture!.single.eventId],
    );
    expect(String(row.meta_capi_token_enc)).toMatch(/^v1:/);
    expect(String(row.meta_capi_token_enc)).not.toContain(META_TOKEN);
    expect(String(row.tiktok_access_token_enc)).toMatch(/^v1:/);

    // Omitting a token keeps it.
    const keep = await request.put(orgPath(), { headers: orgHeaders(), data: { ga4MeasurementId: IDS.ga4MeasurementId } });
    expect((await keep.json()).metaCapiTokenConfigured).toBe(true);

    const pub = await request.get(`/api/events/${fixture!.single.eventSlug}`);
    const pubBody = await pub.json();
    expect(pubBody.tracking).toEqual(IDS);
    const pubRaw = JSON.stringify(pubBody);
    expect(pubRaw).not.toContain(META_TOKEN);
    expect(pubRaw).not.toContain("meta_capi_token");
    expect(pubRaw).not.toContain("tiktok_access_token");

    // Another event of the same organizer stays untouched.
    const other = await request.get(`/api/events/${fixture!.multi.eventSlug}`);
    expect((await other.json()).tracking ?? null).toBeNull();
  });

  test("on/off switch + Google Ads label without ID", async ({ request }) => {
    await request.put(orgPath(), { headers: orgHeaders(), data: { isEnabled: false } });
    expect((await (await request.get(`/api/events/${fixture!.single.eventSlug}`)).json()).tracking).toBeNull();
    await request.put(orgPath(), { headers: orgHeaders(), data: { isEnabled: true, googleAdsConversionId: null } });
    const pub = (await (await request.get(`/api/events/${fixture!.single.eventSlug}`)).json()).tracking;
    expect(pub.googleAdsConversionId).toBeNull();
    expect(pub.googleAdsConversionLabel).toBeNull();
    await configureAll(request);
  });

  test("test connection: dry-run off production; TikTok needs a test code; unconfigured → 400", async ({ request }) => {
    const meta = await request.post(`${orgPath()}/test`, { headers: orgHeaders(), data: { provider: "meta" } });
    expect(await meta.json()).toMatchObject({ ok: true, provider: "meta", result: "dry_run" });
    const tt = await request.post(`${orgPath()}/test`, { headers: orgHeaders(), data: { provider: "tiktok" } });
    expect(tt.status()).toBe(400);
    expect((await tt.json()).code).toBe("tracking_test_code_required");
    const ttOk = await request.post(`${orgPath()}/test`, { headers: orgHeaders(), data: { provider: "tiktok", testEventCode: "TEST123" } });
    expect((await ttOk.json()).result).toBe("dry_run");
    const badProvider = await request.post(`${orgPath()}/test`, { headers: orgHeaders(), data: { provider: "ga4" } });
    expect(badProvider.status()).toBe(400);

    await request.put(orgPath(), { headers: orgHeaders(), data: { metaCapiToken: null } });
    const none = await request.post(`${orgPath()}/test`, { headers: orgHeaders(), data: { provider: "meta" } });
    expect(none.status()).toBe(400);
    expect((await none.json()).code).toBe("tracking_not_configured");
    await configureAll(request);
  });

  test("admin kill switch hides trackers; organizer sees it and cannot lift it", async ({ request }) => {
    test.skip(!state.tokens.admin, "no admin session");
    const orgLock = await request.put(`${orgPath()}/lock`, { headers: orgHeaders(), data: { disabled: true } });
    expect([401, 403, 404]).toContain(orgLock.status());
    const asOrgOnAdmin = await request.put(`${adminPath()}/lock`, { headers: orgHeaders(), data: { disabled: true } });
    expect([401, 403]).toContain(asOrgOnAdmin.status());

    const lock = await request.put(`${adminPath()}/lock`, { headers: adminHeaders(), data: { disabled: true, reason: "Revisión E2E" } });
    expect(lock.status()).toBe(200);
    expect((await (await request.get(`/api/events/${fixture!.single.eventSlug}`)).json()).tracking).toBeNull();
    const seen = await (await request.get(orgPath(), { headers: orgHeaders() })).json();
    expect(seen).toMatchObject({ adminDisabled: true, adminDisabledReason: "Revisión E2E" });
    // Organizer edits don't lift the lock.
    await request.put(orgPath(), { headers: orgHeaders(), data: { isEnabled: true } });
    expect((await (await request.get(`/api/events/${fixture!.single.eventSlug}`)).json()).tracking).toBeNull();

    const unlock = await request.put(`${adminPath()}/lock`, { headers: adminHeaders(), data: { disabled: false } });
    expect((await unlock.json()).adminDisabled).toBe(false);
    expect((await (await request.get(`/api/events/${fixture!.single.eventSlug}`)).json()).tracking).toEqual(IDS);
  });

  test("checkout context: rejects bad ids, ignores unknown payments, never stores personal data", async ({ request }) => {
    const ctx = (data: Record<string, unknown>) => request.post(`/api/events/${fixture!.single.eventSlug}/tracking/context`, { data });
    expect((await ctx({ paymentPublicUuid: "nope" })).status()).toBe(400);
    const unknown = crypto.randomUUID();
    expect((await ctx({ paymentPublicUuid: unknown, fbp: "fb.1.1.1" })).status()).toBe(204);
    const rows = await queryRows(
      "SELECT c.payment_id FROM payment_tracking_contexts c JOIN payments p ON p.id = c.payment_id WHERE p.public_uuid = ?",
      [unknown],
    );
    expect(rows).toHaveLength(0);
  });
});

// ── organizer UI ───────────────────────────────────────────────────────────────────────────────
test.describe.serial("organizer UI", () => {
  test.beforeAll(async ({ request }) => {
    await resetTracking(request);
  });

  test("Marketing is a subsection of Avanzado", async ({ page }, info) => {
    await signInAs(page, "organizer", state.tokens.organizer);
    await page.goto(`/staff/events/${fixture!.single.eventId}/overview`);
    const header = page.locator("header, .sticky").filter({ hasText: "Resumen" }).first();
    await expect(header).toBeVisible({ timeout: 30_000 });
    const openMenu = async () => {
      if (info.project.name === "mobile") await header.or(page.locator(".sticky")).first().getByRole("button").first().click();
    };
    await openMenu();
    const nav = page.getByRole("navigation").filter({ visible: true }).filter({ hasText: "Avanzado" });
    await expect(nav.getByRole("link", { name: "Marketing" })).toHaveCount(0);
    await nav.getByRole("button", { name: /Avanzado/ }).click();
    await expect(nav.getByRole("link", { name: "General" })).toBeVisible();
    await nav.getByRole("link", { name: "Marketing" }).click();
    await expect(page).toHaveURL(/\/marketing$/);
    await expect(page.getByTestId("tracking-fields")).toBeVisible();
    if (info.project.name === "desktop") {
      await expect(nav.getByRole("link", { name: "Marketing" })).toHaveAttribute("aria-current", "page");
    }
  });

  test("Marketing section: validate, save, masked token, remove token", async ({ page }, info) => {
    await signInAs(page, "organizer", state.tokens.organizer);
    await page.goto(`/staff/events/${fixture!.single.eventId}/marketing`);
    await expect(page.getByRole("heading", { name: "Conecta tus píxeles de anuncios a este evento" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("tracking-privacy")).toContainText("Nunca enviamos nombres");

    const ga = page.getByTestId("tracking-ga4MeasurementId");
    await ga.fill("UA-1234-5");
    await ga.blur();
    await expect(page.getByText("El ID de medición debe verse como G-ABC123XYZ.")).toBeVisible();
    await page.getByTestId("tracking-metaCapiToken").fill(META_TOKEN);
    await page.getByTestId("tracking-metaCapiToken").blur();
    await expect(page.getByText("Agrega también el ID del píxel.").first()).toBeVisible();

    await ga.fill(IDS.ga4MeasurementId.toLowerCase());
    await page.getByTestId("tracking-metaPixelId").fill(IDS.metaPixelId);
    await page.getByTestId("tracking-save").click();
    await expect(page.getByText("Configuración de seguimiento guardada")).toBeVisible();

    await page.reload();
    await expect(page.getByTestId("tracking-metaPixelId")).toHaveValue(IDS.metaPixelId);
    await expect(page.getByTestId("tracking-ga4MeasurementId")).toHaveValue(IDS.ga4MeasurementId);
    const token = page.getByTestId("tracking-metaCapiToken");
    await expect(token).toHaveValue("");
    await expect(token).toHaveAttribute("placeholder", /Configurado •••9876/);
    await expect(page.getByTestId("tracking-card-meta")).toContainText("Activo");
    // Token never in the page.
    expect(await page.content()).not.toContain(META_TOKEN);

    // Test connection (dry run on the dev server).
    await page.getByTestId("tracking-test-meta").click();
    await expect(page.getByTestId("tracking-test-result-meta")).toContainText("Configuración válida");

    await page.getByTestId("tracking-metaCapiToken-remove").click();
    await expect(page.getByText("El token se quitará al guardar.")).toBeVisible();
    await page.getByTestId("tracking-save").click();
    await expect(page.getByText("Configuración de seguimiento guardada")).toBeVisible();
    await expect(token).toHaveAttribute("placeholder", "Pega el token (opcional)");
    const [row] = await queryRows("SELECT meta_capi_token_enc FROM event_tracking_settings WHERE event_id = ?", [fixture!.single.eventId]);
    expect(row.meta_capi_token_enc).toBeNull();
  });

  test("admin sees the kill switch; organizer sees the lock banner", async ({ page, request }, info) => {
    test.skip(!state.tokens.admin || info.project.name !== "desktop", "admin UI once");
    await signInAs(page, "admin", state.tokens.admin!);
    await page.goto(`/staff/events/${fixture!.single.eventId}/marketing`);
    await expect(page.getByTestId("tracking-admin-panel")).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("tracking-admin-reason").fill("Pausa E2E");
    await page.getByTestId("tracking-admin-toggle").click();
    await expect(page.getByTestId("tracking-admin-locked")).toContainText("Pausa E2E");

    const orgPage = await page.context().browser()!.newPage();
    await signInAs(orgPage, "organizer", state.tokens.organizer);
    await orgPage.goto(`/staff/events/${fixture!.single.eventId}/marketing`);
    await expect(orgPage.getByTestId("tracking-admin-locked")).toBeVisible({ timeout: 30_000 });
    await expect(orgPage.getByTestId("tracking-admin-panel")).toHaveCount(0);
    await orgPage.close();

    await page.getByTestId("tracking-admin-toggle").click();
    await expect(page.getByTestId("tracking-admin-locked")).toHaveCount(0);
    await request.put(`${adminPath()}/lock`, { headers: adminHeaders(), data: { disabled: false } });
  });
});

// ── public page + checkout ─────────────────────────────────────────────────────────────────────
test.describe.serial("public event page", () => {
  test.beforeAll(async ({ request }) => {
    await resetTracking(request);
    await configureAll(request);
  });

  test("loads each pixel by ID, fires PageView + ViewContent, no automatic Meta config", async ({ page }) => {
    const hits = await stubTrackers(page);
    await page.goto(`/events/${fixture!.single.eventSlug}`);
    await expect(page.getByRole("heading", { name: fixture!.single.eventTitle }).first()).toBeVisible();

    await expect.poll(async () => (await trackLog(page)).length).toBeGreaterThanOrEqual(6);
    const log = await trackLog(page);
    const names = log.map((e) => `${e.provider}:${e.name}`);
    expect(names).toEqual(
      expect.arrayContaining(["meta:PageView", "meta:ViewContent", "ga4:page_view", "ga4:view_item", "tiktok:Page", "tiktok:ViewContent"]),
    );
    // Google Ads only reports the purchase conversion.
    expect(names.filter((n) => n.startsWith("google_ads:"))).toHaveLength(0);
    for (const e of log) {
      if (e.provider === "meta") expect(e.id).toBe(IDS.metaPixelId);
    }

    const queues = await page.evaluate(() => {
      const w = window as unknown as { fbq?: { queue?: unknown[][] }; dataLayer?: IArguments[] };
      return {
        fbq: (w.fbq?.queue ?? []).map((a) => Array.from(a as unknown as unknown[])),
        dataLayer: (w.dataLayer ?? []).map((a) => Array.from(a as unknown as unknown[])),
        disablePushState: (w.fbq as unknown as { disablePushState?: boolean })?.disablePushState,
      };
    });
    expect(queues.fbq).toContainEqual(["set", "autoConfig", false, IDS.metaPixelId]);
    expect(queues.fbq).toContainEqual(["init", IDS.metaPixelId]);
    // Per-pixel calls only (another event's pixel never sees this page).
    expect(queues.fbq.filter((a) => a[0] === "track")).toHaveLength(0);
    expect(queues.disablePushState).toBe(true);
    expect(queues.dataLayer).toContainEqual(["config", IDS.ga4MeasurementId, { send_page_view: false }]);

    await expect.poll(() => hits.length).toBeGreaterThan(0);
    expect(hits.some((h) => h.includes("connect.facebook.net"))).toBe(true);
    expect(hits.some((h) => h.includes(`googletagmanager.com/gtag/js?id=${IDS.ga4MeasurementId}`))).toBe(true);
    expect(hits.some((h) => h.includes(`sdkid=${IDS.tiktokPixelId}`))).toBe(true);
  });

  test("leaving the event page stops tracking (SPA), untracked event loads nothing", async ({ page }) => {
    const hits = await stubTrackers(page);
    await page.goto(`/events/${fixture!.single.eventSlug}`);
    await expect.poll(async () => (await trackLog(page)).length).toBeGreaterThanOrEqual(6);
    const before = (await trackLog(page)).length;

    // Client-side navigation to another (untracked) event.
    await page.evaluate((slug) => {
      window.history.pushState({}, "", `/events/${slug}`);
      window.dispatchEvent(new PopStateEvent("popstate"));
    }, fixture!.multi.eventSlug);
    await expect(page.getByRole("heading", { name: fixture!.multi.eventTitle }).first()).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(1000);
    expect((await trackLog(page)).length).toBe(before);
    expect(await page.evaluate((id) => (window as unknown as Record<string, unknown>)[`ga-disable-${id}`], IDS.ga4MeasurementId)).toBe(true);

    // Fresh load of an untracked event: no tracker request at all.
    hits.length = 0;
    await page.goto(`/events/${fixture!.multi.eventSlug}`);
    await expect(page.getByRole("heading", { name: fixture!.multi.eventTitle }).first()).toBeVisible();
    await page.waitForTimeout(1000);
    expect(hits).toHaveLength(0);
    expect(await trackLog(page)).toHaveLength(0);
    expect(await page.locator("script[data-triboo-tracker]").count()).toBe(0);
  });

  test("checkout: InitiateCheckout + CompleteRegistration with dedup ids, no personal data", async ({ page }, info) => {
    const buyer = identity![info.project.name === "mobile" ? "mobile" : "desktop"].buyer;
    await signInAs(page, "athlete", buyer.token);
    await stubTrackers(page);
    await page.goto(`/events/${fixture!.single.eventSlug}`);
    await expect(page.getByRole("heading", { name: fixture!.single.eventTitle }).first()).toBeVisible();

    const last = `Pixel ${tag} ${info.project.name}`;
    await page.getByRole("tab", { name: "Precios" }).click();
    await page.getByRole("button", { name: "Inscribir a mi familia / grupo" }).filter({ visible: true }).first().click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    const includeMe = dialog.getByRole("checkbox", { name: "Incluirme en este pedido" });
    if ((await includeMe.count()) > 0 && (await includeMe.isChecked())) await includeMe.click();
    await dialog.getByRole("button", { name: "Una persona menos" }).click();
    await dialog.getByRole("button", { name: "Continuar", exact: true }).click();
    await dialog.locator("[id$='-first-name']").first().fill("Pixelia");
    await dialog.locator("[id$='-last-name']").first().fill(last);
    await dialog.locator("[id$='-dob']").first().click();
    await page.getByRole("gridcell").getByRole("button", { name: /\b15\b/ }).first().click();
    await dialog.getByRole("radio", { name: "Femenino" }).or(dialog.getByRole("button", { name: "Femenino", exact: true })).first().click();
    await dialog.getByRole("checkbox", { name: /Yo administro su inscripción/ }).click();
    await dialog.getByRole("combobox").last().click();
    await page.getByRole("option", { name: /^10K · Regular/ }).click();
    await dialog.getByRole("button", { name: "Revisar pedido" }).click();
    await dialog.getByRole("button", { name: "Continuar", exact: true }).click();
    await dialog.getByRole("button", { name: "Confirmar inscripción" }).click();
    await expect(dialog.getByText(/¡Inscripción grupal confirmada!|¡Estás inscrito!/)).toBeVisible({ timeout: 30_000 });

    await expect.poll(async () => (await trackLog(page)).filter((e) => e.name === "CompleteRegistration").length).toBe(2);
    const log = await trackLog(page);
    const metaIc = log.find((e) => e.provider === "meta" && e.name === "InitiateCheckout");
    const metaDone = log.find((e) => e.provider === "meta" && e.name === "CompleteRegistration");
    expect(metaIc?.params).toMatchObject({ value: 0, currency: "MXN", eventID: expect.stringMatching(/^checkout\.[0-9a-f-]{36}$/) });
    expect(metaDone?.params).toMatchObject({ eventID: expect.stringMatching(/^registration\.[0-9a-f-]{36}$/) });
    expect(log.some((e) => e.provider === "ga4" && e.name === "begin_checkout")).toBe(true);
    expect(log.some((e) => e.provider === "ga4" && e.name === "sign_up")).toBe(true);
    expect(log.some((e) => e.provider === "tiktok" && e.name === "InitiateCheckout")).toBe(true);
    // Free: no purchase / Ads conversion.
    expect(log.some((e) => e.name === "Purchase" || e.name === "purchase" || e.provider === "google_ads")).toBe(false);
    // Each event once.
    expect(log.filter((e) => e.provider === "meta" && e.name === "InitiateCheckout")).toHaveLength(1);

    // No personal data anywhere in what the page handed to trackers.
    const everything = JSON.stringify(
      await page.evaluate(() => {
        const w = window as unknown as { fbq?: { queue?: unknown[] }; dataLayer?: unknown[]; ttq?: unknown; __tribooTracking?: unknown };
        const plain = (q: unknown[] | undefined) => (q ?? []).map((a) => Array.from(a as ArrayLike<unknown>));
        return { fbq: plain(w.fbq?.queue), dl: plain(w.dataLayer), log: w.__tribooTracking };
      }),
    );
    for (const pii of [buyer.email, "Pixelia", last, tag]) expect(everything).not.toContain(pii);

    // Free checkout: no ad-cookie context stored.
    const ctx = await queryRows(
      `SELECT c.payment_id FROM payment_tracking_contexts c WHERE c.event_id = ?`,
      [fixture!.single.eventId],
    );
    expect(ctx).toHaveLength(0);
  });
});
