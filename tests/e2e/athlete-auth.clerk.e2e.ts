/**
 * Athlete sign-in through Clerk (Google) — /sso-callback, against the Clerk DEVELOPMENT
 * instance only. Skipped unless E2E_CLERK=1 and the .env keys are pk_test_/sk_test_.
 *
 * The browser holds a REAL Clerk session (backend sign-in token → ticket strategy, bot protection
 * bypassed with @clerk/testing). The dev instance cannot hold a verified email created via API
 * (OAuth-only identifiers), so:
 *   - the unverified-email path runs end to end (real Clerk JWT → our server → clerk_email_unverified);
 *   - success / generic failure answer /api/auth/clerk/athlete at the network edge with a real
 *     Triboo session (email-code login of a seeded athlete) or the server's error body.
 */
import { expect, test } from "@playwright/test";
import { setupClerkTestingToken } from "@clerk/testing/playwright";
import { apiOtpSession, athleteTokenInStorage, authEmail, clerkE2EEnabled, isolateRateLimit, revokeAthleteSessions, seedAuthAthlete } from "./support/auth";
import { cleanupClerkUsers, clerkSessionId, createEmailLessClerkUser, setupClerkForTests, signInClerkUser } from "./support/clerk";
import { loadState } from "./support/state";

const gate = clerkE2EEnabled();
test.skip(!gate.enabled, gate.reason);

const state = loadState();
const SYNC_URL = /\/api\/auth\/clerk\/athlete$/;


test.beforeAll(async () => {
  await setupClerkForTests();
});

test.afterAll(async () => {
  await cleanupClerkUsers();
});

test.beforeEach(async ({ page }) => {
  await setupClerkTestingToken({ page });
  await isolateRateLimit(page);
});

/** Clerk-signed-in browser on a neutral page (Clerk loads on every route). */
async function clerkSignedIn(page: import("@playwright/test").Page, tag: string) {
  const userId = await createEmailLessClerkUser(tag);
  await page.goto("/help");
  await signInClerkUser(page, userId);
  await expect.poll(() => clerkSessionId(page)).toBeTruthy();
  return userId;
}

/** Answer the Clerk → Triboo exchange with a real Triboo session for a seeded athlete. */
async function answerSyncWithAthlete(page: import("@playwright/test").Page, request: import("@playwright/test").APIRequestContext, email: string) {
  await seedAuthAthlete(email);
  const session = await apiOtpSession(request, email);
  const seen: string[] = [];
  await page.route(SYNC_URL, async (route) => {
    const body = route.request().postDataJSON() as { sessionToken?: string };
    seen.push(String(body?.sessionToken ?? ""));
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...session, isNew: false }) });
  });
  return { session, seen };
}

test("SSO success: /sso-callback exchanges the Clerk session and lands in /portal", async ({ page, request }, info) => {
  await clerkSignedIn(page, `ok-${info.project.name}`);
  const { seen } = await answerSyncWithAthlete(page, request, authEmail("clerkok", info.project.name));
  await page.goto("/sso-callback");
  await expect(page).toHaveURL(/\/portal\/?$/, { timeout: 30_000 });
  expect(await athleteTokenInStorage(page)).toBeTruthy();
  // The app sent a Clerk session JWT (three base64url segments), not an empty token.
  expect(seen[0]).toMatch(/^[\w-]+\.[\w-]+\.[\w-]+$/);
});

test("SSO success honors returnTo", async ({ page, request }, info) => {
  await clerkSignedIn(page, `rt-${info.project.name}`);
  await answerSyncWithAthlete(page, request, authEmail("clerkrt", info.project.name));
  const target = `/events/${state.eventSlug}`;
  await page.goto(`/sso-callback?returnTo=${encodeURIComponent(target)}`);
  await expect(page).toHaveURL(new RegExp(`${target}$`), { timeout: 30_000 });
});

test("SSO with no verified email (real server): shows its message, back to login, no loop", async ({ page }, info) => {
  await clerkSignedIn(page, `unv-${info.project.name}`);
  const sync = page.waitForResponse(SYNC_URL);
  await page.goto("/sso-callback");
  const res = await sync;
  expect(res.status()).toBe(401);
  expect(await res.json()).toMatchObject({ code: "clerk_email_unverified" });

  await expect(page.getByText("No pudimos obtener un correo verificado de esa cuenta. Entra con el código por correo.")).toBeVisible({ timeout: 30_000 });
  // The unusable Clerk session is dropped so /login cannot auto-resume into the same error.
  await expect.poll(() => clerkSessionId(page)).toBeNull();
  await page.getByRole("link", { name: "Volver a iniciar sesión" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.waitForTimeout(3_000);
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator("#athlete-email")).toBeVisible();
});

test("SSO failure (invalid social session): translated error, back to login, no loop", async ({ page }, info) => {
  await clerkSignedIn(page, `bad-${info.project.name}`);
  let syncCalls = 0;
  await page.route(SYNC_URL, (route) => {
    syncCalls++;
    return route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({ error: "Sesión social inválida o expirada. Intenta de nuevo.", code: "invalid_clerk_session" }),
    });
  });
  await page.goto("/sso-callback");
  await expect(page.getByText("Sesión social inválida o expirada. Intenta de nuevo.")).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => clerkSessionId(page)).toBeNull();
  await page.getByRole("link", { name: "Volver a iniciar sesión" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.waitForTimeout(3_000);
  await expect(page).toHaveURL(/\/login$/);
  expect(syncCalls).toBe(1);
});

test("expired Triboo session with a live Clerk session re-auths silently (no dialog)", async ({ page, request }, info) => {
  await clerkSignedIn(page, `silent-${info.project.name}`);
  const email = authEmail("clerksilent", info.project.name);
  await answerSyncWithAthlete(page, request, email);
  await page.goto("/sso-callback");
  await expect(page).toHaveURL(/\/portal\/?$/, { timeout: 30_000 });

  // The next exchange issues a fresh Triboo session. Mint it and wire the route BEFORE revoking:
  // background requests (desktop sidebar) can 401 the instant the old session dies, and a resume
  // answered by the stale route would burn the 60s silent-resume cooldown.
  const fresh = await apiOtpSession(request, email);
  await page.unroute(SYNC_URL);
  await page.route(SYNC_URL, (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...fresh, isNew: false }) }),
  );
  await revokeAthleteSessions(email, { exceptToken: fresh.token });
  await page.evaluate(() => {
    window.history.pushState({}, "", "/portal/registrations");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(page.getByText("Sesión restaurada. Intenta de nuevo.").first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page).toHaveURL(/\/portal\/registrations$/);
  await expect.poll(() => athleteTokenInStorage(page)).toBe(fresh.token);
});

test("logout ends both sessions; /login does not auto-resume from Clerk", async ({ page, request }, info) => {
  await clerkSignedIn(page, `out-${info.project.name}`);
  let syncCalls = 0;
  const email = authEmail("clerkout", info.project.name);
  await seedAuthAthlete(email);
  const session = await apiOtpSession(request, email);
  await page.route(SYNC_URL, (route) => {
    syncCalls++;
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...session, isNew: false }) });
  });
  await page.goto("/sso-callback");
  await expect(page).toHaveURL(/\/portal\/?$/, { timeout: 30_000 });
  expect(syncCalls).toBe(1);

  if (info.project.name !== "desktop") await page.getByRole("button", { name: "Abrir menú" }).click();
  await page.getByRole("button", { name: "Cerrar sesión" }).filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/\/login/);
  await expect.poll(() => clerkSessionId(page)).toBeNull();
  expect(await athleteTokenInStorage(page)).toBeNull();

  await page.goto("/portal");
  await expect(page).toHaveURL(/\/login/);
  await page.waitForTimeout(3_000);
  await expect(page).toHaveURL(/\/login/);
  expect(syncCalls).toBe(1);
});
