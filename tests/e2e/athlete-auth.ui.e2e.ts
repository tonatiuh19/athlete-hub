/**
 * Athlete sign-in E2E (desktop + iPhone 13): the real /login flow, no injected tokens.
 *
 * Email code (OTP) athletes are seeded per test as e2e-auth-*-<run>@test.local (teardown deletes
 * them, their sessions and codes). The app emails the code; the spec swaps the stored hash for a
 * known code (tests/e2e/support/auth.ts). Each test gets its own client IP for the auth rate
 * limiter. Real-Clerk scenarios live in athlete-auth.clerk.e2e.ts (E2E_CLERK=1, dev keys only).
 */
import { expect, test, type Page } from "@playwright/test";
import {
  KNOWN_OTP,
  apiOtpSession,
  athleteByEmail,
  athleteTokenInStorage,
  authEmail,
  expireOtps,
  isolateRateLimit,
  loginWithOtp,
  maxOtpId,
  otpInputs,
  randomTestIp,
  revokeAthleteSessions,
  seedAuthAthlete,
  setKnownOtp,
  submitLoginEmail,
  typeOtp,
} from "./support/auth";
import { loadState } from "./support/state";

const state = loadState();
const INSTAGRAM_IOS_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 337.0.0.22.90 (iPhone14,5; iOS 17_5; es_MX; es; scale=3.00; 1170x2532; 615361149)";
/** Every Clerk asset / Frontend API host (dev: *.clerk.accounts.dev, prod: clerk.<domain>). */
const CLERK_URL = /clerk\.accounts\.dev|\.clerk\.com|\/\/clerk\.|clerk-js|clerk\.browser/;

/** Counts full document loads of the main frame from now on (SPA navigations don't count). */
async function documentRequestCounter(page: Page) {
  let n = 0;
  page.on("request", (r) => {
    if (r.isNavigationRequest() && r.frame() === page.mainFrame()) n++;
  });
  return () => n;
}

async function expectPortal(page: Page) {
  await expect(page).toHaveURL(/\/portal\/?$/, { timeout: 20_000 });
  await expect.poll(() => athleteTokenInStorage(page)).toBeTruthy();
}

test.describe("athlete login · email code", () => {
  test.beforeEach(async ({ page }) => {
    await isolateRateLimit(page);
  });

  test("existing athlete signs in with the emailed code and lands in /portal", async ({ page }, info) => {
    const email = authEmail("otp", info.project.name);
    await seedAuthAthlete(email, { firstName: "Otp" });
    await page.goto("/login");
    await loginWithOtp(page, email);
    await expectPortal(page);
    // The session the browser holds is accepted by the API.
    const me = await page.evaluate(async () => {
      const r = await fetch("/api/athlete/me", {
        headers: { Authorization: `Bearer ${localStorage.getItem("athlete_hub_athlete_token")}` },
      });
      return r.status;
    });
    expect(me).toBe(200);
  });

  test("new athlete: email → profile form → code → portal, profile saved", async ({ page }, info) => {
    const email = authEmail("signup", info.project.name);
    await page.goto("/login");
    await submitLoginEmail(page, email);

    await expect(page.locator("#athlete-first-name")).toBeVisible();
    // Required-field validation is translated.
    await page.getByRole("button", { name: "Enviar código y continuar" }).click();
    await expect(page.getByText("Este campo es obligatorio").or(page.getByText("Requerido")).first()).toBeVisible();

    await page.locator("#athlete-first-name").fill("Nueva");
    await page.locator("#athlete-last-name").fill("Atleta");
    await page.locator("#athlete-register-dob").click();
    const day = page.getByRole("gridcell").getByRole("button", { name: /\b15\b/ }).first();
    await day.click();
    await expect(page.locator("#athlete-register-dob")).not.toContainText("Selecciona");
    await page.getByRole("combobox").filter({ hasText: "Selecciona género" }).click();
    await page.getByRole("option", { name: "Femenino" }).click();
    await page.locator("#athlete-register-legal").click();

    const since = await maxOtpId(email);
    await page.getByRole("button", { name: "Enviar código y continuar" }).click();
    await otpInputs(page);
    await setKnownOtp(email, KNOWN_OTP, since);
    await typeOtp(page, KNOWN_OTP);
    await expectPortal(page);

    const row = await athleteByEmail(email);
    expect(row).toMatchObject({ first_name: "Nueva", last_name: "Atleta", gender: "female" });
    expect(row?.date_of_birth).toBeTruthy();
    expect(row?.email_verified_at).toBeTruthy();
  });

  test("athlete without birth date / gender completes the profile before the portal", async ({ page }, info) => {
    const email = authEmail("incomplete", info.project.name);
    await seedAuthAthlete(email, { complete: false });
    await page.goto("/login");
    await loginWithOtp(page, email);
    await expect(page).toHaveURL(/\/portal\/complete-profile/);
    await expect(page.getByRole("heading", { name: "Completa tu perfil de atleta" }).first()).toBeVisible();

    await page.locator("[id$='-dob']").first().click();
    await page.getByRole("gridcell").getByRole("button", { name: /\b15\b/ }).first().click();
    await page.getByRole("combobox").filter({ hasText: "Selecciona género" }).click();
    await page.getByRole("option", { name: "Masculino" }).click();
    await page.getByRole("button", { name: "Guardar y continuar" }).click();
    await expectPortal(page);
    expect(await athleteByEmail(email)).toMatchObject({ gender: "male" });
  });

  test("wrong and expired codes show the translated error; the athlete can retry", async ({ page }, info) => {
    const email = authEmail("badotp", info.project.name);
    await seedAuthAthlete(email);
    await page.goto("/login");
    const since = await maxOtpId(email);
    await submitLoginEmail(page, email);
    await otpInputs(page);
    await setKnownOtp(email, KNOWN_OTP, since);

    await typeOtp(page, "111111");
    await expect(page.getByText("Código inválido o expirado")).toBeVisible();
    await expect(page).toHaveURL(/\/login/);

    // Right code, but expired.
    await expireOtps(email);
    const first = await otpInputs(page);
    await first.click();
    for (let i = 0; i < 6; i++) await page.keyboard.press("Backspace");
    await typeOtp(page, KNOWN_OTP);
    await expect(page.getByText("Código inválido o expirado")).toBeVisible();
    await expect(page).toHaveURL(/\/login/);

    // "Reenviar código" issues a fresh one that works.
    const before = await maxOtpId(email);
    await page.getByRole("button", { name: /Reenviar código/ }).click();
    await setKnownOtp(email, "135790", before);
    await first.click();
    for (let i = 0; i < 6; i++) await page.keyboard.press("Backspace");
    await typeOtp(page, "135790");
    await expectPortal(page);
  });

  test("too many attempts shows the rate-limit message", async ({ page, request }, info) => {
    const email = authEmail("ratelimit", info.project.name);
    await seedAuthAthlete(email);
    // The per-email verify bucket allows 12 tries / 15 min: burn them from other IPs.
    for (let i = 0; i < 12; i++) {
      await request.post("/api/auth/athlete/verify-otp", {
        data: { email, code: "000000" },
        headers: { "x-forwarded-for": randomTestIp() },
      });
    }
    await page.goto("/login");
    await submitLoginEmail(page, email);
    await otpInputs(page);
    await typeOtp(page, "000001");
    await expect(page.getByText(/Demasiados intentos\. Vuelve a intentar en \d+ segundos\./)).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });
});

test.describe("athlete login · returnTo", () => {
  test.beforeEach(async ({ page }) => {
    await isolateRateLimit(page);
  });

  test("login from /login?returnTo=/events/<slug> returns to the event", async ({ page }, info) => {
    const email = authEmail("return", info.project.name);
    await seedAuthAthlete(email);
    const target = `/events/${state.eventSlug}`;
    await page.goto(`/login?returnTo=${encodeURIComponent(target)}`);
    await loginWithOtp(page, email);
    await expect(page).toHaveURL(new RegExp(`${target}$`), { timeout: 20_000 });
    await expect(page.getByRole("heading", { name: state.eventTitle }).first()).toBeVisible();
  });

  for (const [i, evil] of ["//evil.example/phish", "/\\evil.example/phish", "https://evil.example/", "/login?returnTo=/portal"].entries()) {
    test(`unsafe returnTo ${JSON.stringify(evil)} falls back to /portal`, async ({ page }, info) => {
      const email = authEmail(`evil${i}`, info.project.name);
      await seedAuthAthlete(email);
      await page.goto(`/login?returnTo=${encodeURIComponent(evil)}`);
      await loginWithOtp(page, email);
      await expectPortal(page);
      expect(new URL(page.url()).host).toBe(new URL(info.project.use.baseURL ?? "http://localhost:8080").host);
    });
  }
});

test.describe("athlete session · expiry and logout", () => {
  test.beforeEach(async ({ page }) => {
    await isolateRateLimit(page);
  });

  test("401 mid-session opens the 'Tu sesión expiró' dialog (no hard redirect) and returns after sign-in", async ({ page }, info) => {
    const email = authEmail("expired", info.project.name);
    await seedAuthAthlete(email);
    await page.goto("/login?returnTo=%2Fportal%2Fprofile");
    await loginWithOtp(page, email);
    await expect(page).toHaveURL(/\/portal\/profile$/, { timeout: 20_000 });

    await revokeAthleteSessions(email);
    let hardNavigations = 0;
    page.on("framenavigated", (f) => {
      if (f === page.mainFrame() && /\/login/.test(f.url())) hardNavigations++;
    });
    // Any authenticated call now answers 401 (the stored JWT's session row is inactive).
    await page.evaluate(() => {
      window.history.pushState({}, "", "/portal/registrations");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });

    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toBeVisible({ timeout: 20_000 });
    await expect(dialog.getByRole("heading", { name: "Tu sesión expiró" })).toBeVisible();
    await expect(page).toHaveURL(/\/portal\/registrations$/);
    expect(hardNavigations).toBe(0);

    await dialog.getByRole("button", { name: "Iniciar sesión de nuevo" }).click();
    await expect(page).toHaveURL(/\/login\?returnTo=%2Fportal%2Fregistrations/);
    await loginWithOtp(page, email);
    await expect(page).toHaveURL(/\/portal\/registrations$/, { timeout: 20_000 });
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
  });

  test("'Ahora no' closes the dialog; the portal then hands over to /login in-app (no reload)", async ({ page, request }, info) => {
    const email = authEmail("later", info.project.name);
    await seedAuthAthlete(email);
    const { token } = await apiOtpSession(request, email);
    await page.addInitScript((t) => {
      if (!sessionStorage.getItem("e2e-seeded")) {
        localStorage.setItem("athlete_hub_athlete_token", t);
        sessionStorage.setItem("e2e-seeded", "1");
      }
    }, token);
    await page.goto("/portal");
    await expect(page).toHaveURL(/\/portal\/?$/);
    // Simulated expiry at the network edge: the next athlete API call answers 401.
    await page.route(/\/api\/athlete\//, (route) =>
      route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ error: "Session expired" }) }),
    );
    await page.evaluate(() => {
      window.history.pushState({}, "", "/portal/registrations");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toBeVisible({ timeout: 20_000 });
    // The page underneath stays mounted while the dialog is open.
    await expect(page).toHaveURL(/\/portal\/registrations$/);
    const documents = await documentRequestCounter(page);
    await dialog.getByRole("button", { name: "Ahora no" }).click();
    await expect(dialog).toBeHidden();
    // /portal needs a session, so it routes to the login form client-side.
    await expect(page).toHaveURL(/\/login/);
    await expect(page.locator("#athlete-email")).toBeVisible();
    expect(documents()).toBe(0);
  });

  test("logout clears the session; /portal then redirects to login and nothing auto-resumes", async ({ page }, info) => {
    const email = authEmail("logout", info.project.name);
    await seedAuthAthlete(email);
    await page.goto("/login");
    await loginWithOtp(page, email);
    await expectPortal(page);

    if (info.project.name !== "desktop") {
      await page.getByRole("button", { name: "Abrir menú" }).click();
    }
    await page.getByRole("button", { name: "Cerrar sesión" }).filter({ visible: true }).first().click();
    await expect(page).toHaveURL(/\/login/);
    expect(await athleteTokenInStorage(page)).toBeNull();

    await page.goto("/portal");
    await expect(page).toHaveURL(/\/login/);
    // Stays on the login form (no silent re-login loop).
    await page.waitForTimeout(2_500);
    await expect(page).toHaveURL(/\/login/);
    await expect(page.locator("#athlete-email")).toBeVisible();
    expect(await athleteTokenInStorage(page)).toBeNull();
  });
});

test.describe("in-app browser (Instagram)", () => {
  test.use({ userAgent: INSTAGRAM_IOS_UA });

  test("Google button is replaced by the notice and the email code still works", async ({ page }, info) => {
    await isolateRateLimit(page);
    const email = authEmail("insta", info.project.name);
    await seedAuthAthlete(email);
    await page.goto("/login");
    const notice = page.getByRole("note");
    await expect(notice).toContainText("El acceso con Google no funciona dentro de esta app");
    await expect(notice).toContainText("Abrir en Safari");
    await expect(page.getByRole("button", { name: /Google|Facebook/ })).toHaveCount(0);

    await loginWithOtp(page, email);
    await expectPortal(page);
  });
});

test.describe("Clerk JS unavailable (blocker / offline CDN)", () => {
  test("login stays usable through the email code", async ({ page }, info) => {
    await page.route(CLERK_URL, (route) => route.abort("blockedbyclient"));
    await isolateRateLimit(page);
    const email = authEmail("noclerk", info.project.name);
    await seedAuthAthlete(email);
    await page.goto("/login");
    await expect(page.locator("#athlete-email")).toBeVisible();
    await loginWithOtp(page, email);
    await expectPortal(page);
  });

  test("/sso-callback explains that secure sign-in could not load (blocked)", async ({ page }) => {
    test.setTimeout(90_000);
    await page.route(CLERK_URL, (route) => route.abort("blockedbyclient"));
    await page.goto("/sso-callback");
    await expect(page.getByText(/No pudimos cargar el inicio de sesión seguro/)).toBeVisible({ timeout: 40_000 });
    await page.getByRole("link", { name: "Volver a iniciar sesión" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.locator("#athlete-email")).toBeVisible();
  });

  test("/sso-callback explains that secure sign-in could not load (hanging CDN)", async ({ page }) => {
    test.setTimeout(90_000);
    // Never answer: neither ClerkLoaded nor ClerkFailed ever fires.
    await page.route(CLERK_URL, () => undefined);
    await page.goto("/sso-callback", { waitUntil: "commit" });
    await expect(page.getByText("Completando inicio de sesión…").first()).toBeVisible();
    await expect(page.getByText(/No pudimos cargar el inicio de sesión seguro/)).toBeVisible({ timeout: 40_000 });
  });
});

test.describe("Clerk JS loads late (slow network)", () => {
  test("the page is not remounted: typed text stays and data is requested once", async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(CLERK_URL, async (route) => {
      await held;
      await route.continue();
    });
    const clerkLoaded = () =>
      page.waitForFunction(() => (window as unknown as { Clerk?: { loaded?: boolean } }).Clerk?.loaded === true, null, { timeout: 30_000 });

    let detailRequests = 0;
    page.on("request", (r) => {
      if (new URL(r.url()).pathname === `/api/events/${state.eventSlug}`) detailRequests++;
    });
    await page.goto(`/events/${state.eventSlug}`, { waitUntil: "commit" });
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    const before = detailRequests;
    expect(before).toBeGreaterThan(0);

    await page.goto("/login", { waitUntil: "commit" });
    const email = page.locator("#athlete-email");
    await email.fill("escribiendo@test.local");
    await email.evaluate((el) => el.setAttribute("data-same-node", "1"));
    release();
    await clerkLoaded();
    await page.waitForTimeout(1000);
    await expect(email).toHaveValue("escribiendo@test.local");
    await expect(email).toHaveAttribute("data-same-node", "1");

    // Same check on data: Clerk finishing on an event page adds no request.
    detailRequests = 0;
    await page.goto(`/events/${state.eventSlug}`);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await clerkLoaded();
    await page.waitForTimeout(1000);
    expect(detailRequests).toBe(before);
  });
});

test.describe("page responses are never JSON", () => {
  test("unknown page navigation → SPA 404 page (HTML)", async ({ page }) => {
    const res = await page.goto("/e2e-auth-definitely-missing-page");
    expect(res?.headers()["content-type"] ?? "").toContain("text/html");
    await expect(page.locator("body")).not.toHaveText("");
    await expect(page.locator("body")).not.toContainText('{"error"');
    await expect(page.getByText("404").first()).toBeVisible();
  });

  test("server page renderer (what Vercel routes pages to) answers HTML 404 for unknown pages", async ({ request }) => {
    // :8081 is the Express app itself (the dev proxy only forwards /api).
    const api = "http://localhost:8081";
    for (const path of ["/e2e-auth-missing", "/events/e2e-auth-no-such-event", "/blog/e2e-auth-no-such-post"]) {
      const res = await request.get(`${api}${path}`, { headers: { Accept: "text/html" } });
      expect(res.status(), path).toBe(404);
      expect(res.headers()["content-type"], path).toContain("text/html");
      const body = await res.text();
      expect(body, path).toContain("<html");
      expect(body.trim().startsWith("{"), path).toBe(false);
    }
    // A real page renders 200 HTML.
    const login = await request.get(`${api}/login`, { headers: { Accept: "text/html" } });
    expect(login.headers()["content-type"]).toContain("text/html");
  });
});

test.describe("error boundary · stale lazy chunk", () => {
  test("a chunk that fails to load reloads once, then shows 'Algo salió mal' — never a blank screen", async ({ page }) => {
    const documents = await documentRequestCounter(page);
    // The /help route's lazy module (dev: served as /client/pages/Help.tsx).
    await page.route(/\/client\/pages\/Help\.tsx/, (route) => route.abort("failed"));
    await page.goto("/help");
    await expect(page.getByRole("heading", { name: "Algo salió mal" })).toBeVisible({ timeout: 20_000 });
    expect(documents()).toBe(2); // first load + exactly one automatic reload
    await expect(page.getByRole("button", { name: "Recargar página" })).toBeVisible();

    // Once the asset is reachable again, "Recargar página" recovers.
    await page.unroute(/\/client\/pages\/Help\.tsx/);
    await page.getByRole("button", { name: "Recargar página" }).click();
    await expect(page.getByRole("heading", { name: "Algo salió mal" })).toHaveCount(0, { timeout: 20_000 });
    await expect(page.locator("main, #root").first()).not.toBeEmpty();
  });
});
