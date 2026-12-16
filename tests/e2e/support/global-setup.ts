import { execFileSync } from "node:child_process";
import fs from "node:fs";
import type { FullConfig } from "@playwright/test";
import { E2E_STATE_FILE } from "./constants";
import { pingWebhookSecret, resolveCliWebhookSecret, startStripeListener, stopStripeListener } from "./stripe-listener";

/**
 * Runs after the webServer is up. Paid suite (unless E2E_SKIP_PAID=1): start `stripe listen`
 * forwarding to the app and verify the server verifies signatures with the CLI secret.
 * Then seed via tsx (needs the app's createSession) and persist state for specs + teardown.
 */
export default async function globalSetup(config: FullConfig) {
  const baseURL = String(config.projects[0]?.use?.baseURL ?? "http://localhost:8080");
  const paid = process.env.E2E_SKIP_PAID !== "1";
  if (paid) {
    const secret = resolveCliWebhookSecret();
    if (!secret) {
      throw new Error(
        "[e2e] Paid suite needs the Stripe CLI (`stripe`, or STRIPE_CLI_PATH) and an sk_test_ STRIPE_SECRET_KEY. " +
          "Set E2E_SKIP_PAID=1 to run only the free-flow specs.",
      );
    }
    await startStripeListener(`${baseURL}/api/webhooks/stripe`);
    try {
      process.env.E2E_WEBHOOK_PING_ID = await pingWebhookSecret(baseURL, secret);
    } catch (err) {
      stopStripeListener();
      throw err;
    }
  }
  let out: string;
  try {
    out = execFileSync("npx", ["tsx", "tests/e2e/support/seed.ts"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
    });
  } catch (err) {
    stopStripeListener();
    throw err;
  }
  const line = out.split("\n").find((l) => l.startsWith("@@E2E_STATE@@"));
  if (!line) {
    stopStripeListener();
    throw new Error(`E2E seed produced no state:\n${out}`);
  }
  const state = JSON.parse(line.slice("@@E2E_STATE@@".length));
  state.startedAt = Math.floor(Date.now() / 1000) - 120;
  state.webhookPingId = process.env.E2E_WEBHOOK_PING_ID ?? null;
  fs.writeFileSync(E2E_STATE_FILE, JSON.stringify(state));
}
