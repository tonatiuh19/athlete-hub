import { defineConfig, devices } from "@playwright/test";

/**
 * Browser E2E (`npm run test:e2e`). Runs against the local dev app (:8080), which uses the .env
 * database: global setup seeds a tagged "(Test Event)" + @test.local accounts and injects
 * short-lived sessions; global teardown deletes all of it. Specs: tests/e2e/*.e2e.ts
 * (kept out of vitest / deploy:prod).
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
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: "npm run dev",
    url: "http://localhost:8080",
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
