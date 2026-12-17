import { defineConfig, devices } from "@playwright/test";
import { resolveCliWebhookSecret } from "./tests/e2e/support/stripe-listener";

// Paid suite: the dev server must verify webhooks with the `stripe listen` secret (see
// tests/e2e/support/stripe-listener.ts). Resolved here because webServer starts before globalSetup.
const cliWebhookSecret = resolveCliWebhookSecret();

/**
 * Browser E2E (`npm run test:e2e`). Runs against the local dev app (:8080), which uses the .env
 * database: global setup seeds a tagged "(Test Event)" + @test.local accounts and injects
 * short-lived sessions; global teardown deletes all of it. Specs: tests/e2e/*.e2e.ts
 * (kept out of vitest / deploy:prod).
 *
 * Paid checkout (tests/e2e/paid-checkout*.e2e.ts) runs in Stripe TEST mode: globalSetup starts
 * `stripe listen` → /api/webhooks/stripe. If a dev server is already running on :8080 it must have
 * been started with the CLI secret (STRIPE_WEBHOOK_SECRET=$(stripe listen --print-secret)); setup
 * fails fast with that hint otherwise. E2E_SKIP_PAID=1 skips the paid fixture and specs.
 */
export default defineConfig({
  testDir: "tests/e2e",
  testMatch: /.*\.e2e\.ts$/,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  globalSetup: "./tests/e2e/support/global-setup.ts",
  globalTeardown: "./tests/e2e/support/global-teardown.ts",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:8080",
    locale: "es-MX",
    timezoneId: "America/Cancun",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] }, testIgnore: /athlete-auth.*\.e2e\.ts$/ },
    // Athlete sign-in runs on an iPhone 13 profile (viewport, touch, iOS UA) in Chromium.
    {
      name: "iphone",
      use: { ...devices["iPhone 13"], defaultBrowserType: "chromium" },
      testMatch: /athlete-auth.*\.e2e\.ts$/,
    },
  ],
  webServer: {
    command: "npm run dev",
    url: "http://localhost:8080",
    reuseExistingServer: true,
    timeout: 120_000,
    // DB_POOL_CONNECTION_LIMIT=2 mirrors a Vercel instance's pool (see resolvePoolConnectionLimit):
    // concurrent confirm + webhook must not exhaust it (paid-checkout.api.e2e.ts race test).
    env: {
      DB_POOL_CONNECTION_LIMIT: "2",
      ...(cliWebhookSecret ? { STRIPE_WEBHOOK_SECRET: cliWebhookSecret } : {}),
    },
  },
});
