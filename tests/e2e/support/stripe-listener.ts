/**
 * `stripe listen` lifecycle for the paid E2E suite (Playwright runner process only).
 *
 * The webhook secret printed by `stripe listen --print-secret` is stable for the CLI + account, so
 * playwright.config.ts resolves it BEFORE the dev webServer starts and passes it as
 * STRIPE_WEBHOOK_SECRET (the API reads it per request; dotenv never overrides process env).
 * globalSetup then starts the forwarder and verifies the running server accepts that secret
 * (catches a reused dev server that was started with the .env secret).
 */
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import Stripe from "stripe";
import { E2E_CACHE_DIR, E2E_FORWARDED_EVENTS } from "./stripe";

export const STRIPE_CLI = process.env.STRIPE_CLI_PATH || "stripe";
const PID_FILE = path.join(E2E_CACHE_DIR, "stripe-listen.pid");
const LOG_FILE = path.join(E2E_CACHE_DIR, "stripe-listen.log");

function testKey(): string | null {
  const key = process.env.STRIPE_SECRET_KEY?.trim() ?? "";
  return key.startsWith("sk_test_") ? key : null;
}

/** whsec_… for the local forwarder, or null when the CLI / a test key is unavailable. */
export function resolveCliWebhookSecret(): string | null {
  if (process.env.E2E_STRIPE_WEBHOOK_SECRET) return process.env.E2E_STRIPE_WEBHOOK_SECRET;
  const key = testKey();
  if (!key || process.env.E2E_SKIP_PAID === "1") return null;
  try {
    const out = execFileSync(STRIPE_CLI, ["listen", "--print-secret", "--api-key", key], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 30_000,
    }).trim();
    if (!out.startsWith("whsec_")) return null;
    process.env.E2E_STRIPE_WEBHOOK_SECRET = out; // workers re-evaluate the config: reuse
    return out;
  } catch {
    return null;
  }
}

export function stopStripeListener() {
  if (!fs.existsSync(PID_FILE)) return;
  const pid = Number(fs.readFileSync(PID_FILE, "utf8"));
  try {
    if (pid) process.kill(-pid, "SIGTERM"); // whole process group (detached)
  } catch {
    try {
      if (pid) process.kill(pid, "SIGTERM");
    } catch {
      /* already gone */
    }
  }
  fs.rmSync(PID_FILE, { force: true });
}

export async function startStripeListener(forwardTo: string): Promise<void> {
  const key = testKey();
  if (!key) throw new Error("[e2e] STRIPE_SECRET_KEY must be an sk_test_ key for the paid suite");
  stopStripeListener(); // stale forwarder from an aborted run
  fs.mkdirSync(E2E_CACHE_DIR, { recursive: true });
  const log = fs.openSync(LOG_FILE, "w");
  const child = spawn(
    STRIPE_CLI,
    ["listen", "--api-key", key, "--forward-to", forwardTo, "--events", E2E_FORWARDED_EVENTS.join(",")],
    { detached: true, stdio: ["ignore", log, log] },
  );
  child.unref();
  fs.writeFileSync(PID_FILE, String(child.pid));
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    const text = fs.readFileSync(LOG_FILE, "utf8");
    if (/Ready!/.test(text)) return;
    if (child.exitCode != null) break;
    await new Promise((r) => setTimeout(r, 300));
  }
  stopStripeListener();
  throw new Error(`[e2e] stripe listen did not become ready:\n${fs.readFileSync(LOG_FILE, "utf8")}`);
}

/**
 * Signed no-op event (unknown type → stored as 'ignored'): proves the server on baseURL verifies
 * with the CLI secret. Returns the event id so teardown can delete its stripe_webhook_events row.
 */
export async function pingWebhookSecret(baseURL: string, secret: string): Promise<string> {
  const eventId = `evt_e2e_ping_${Date.now().toString(36)}`;
  const payload = JSON.stringify({
    id: eventId,
    object: "event",
    type: "e2e.ping",
    api_version: null,
    created: Math.floor(Date.now() / 1000),
    data: { object: {} },
    livemode: false,
    pending_webhooks: 0,
    request: null,
  });
  const header = new Stripe(testKey() ?? "sk_test_x").webhooks.generateTestHeaderString({ payload, secret });
  const res = await fetch(`${baseURL}/api/webhooks/stripe`, {
    method: "POST",
    headers: { "content-type": "application/json", "stripe-signature": header },
    body: payload,
  });
  if (res.status !== 200) {
    throw new Error(
      `[e2e] ${baseURL} rejected a webhook signed with the stripe-listen secret (HTTP ${res.status}). ` +
        "A dev server is probably already running with the .env STRIPE_WEBHOOK_SECRET (Playwright reused it). " +
        "Stop it and re-run, or start it as: STRIPE_WEBHOOK_SECRET=$(stripe listen --print-secret) npm run dev",
    );
  }
  return eventId;
}
