/**
 * Stripe TEST-mode helpers for the paid-checkout E2E suite (seed, teardown, specs).
 *
 * Safety: every entry point refuses to run unless STRIPE_SECRET_KEY is an `sk_test_` key.
 *
 * Connected account: the platform profile does not allow platform-collected requirements, so
 * Custom / controller(dashboard=none) / Accounts v2 creation is refused by Stripe. The app's
 * own fallback is Express (transfers only), which is what we reuse here. One Express account is
 * created once (metadata.e2e = "athlete-hub"), cached in tests/e2e/.cache/stripe-connect.json,
 * and reused forever. Express onboarding (ToS + remaining KYC) can only be finished on Stripe's
 * hosted page (it has a CAPTCHA, so it is NOT automated): run `npm run test:e2e:stripe-onboarding`
 * once and complete it with Stripe's test values.
 */
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import Stripe from "stripe";

export const E2E_CACHE_DIR = "tests/e2e/.cache";
export const E2E_CONNECT_CACHE_FILE = path.join(E2E_CACHE_DIR, "stripe-connect.json");
export const E2E_CONNECT_METADATA = { e2e: "athlete-hub" } as const;

/** Events the app's webhook handler acts on (forwarded by `stripe listen`). */
export const E2E_FORWARDED_EVENTS = [
  "payment_intent.succeeded",
  "payment_intent.payment_failed",
  "payment_intent.canceled",
  "payment_intent.requires_action",
  "payment_intent.processing",
] as const;

export function e2eStripe(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY?.trim() ?? "";
  if (!key.startsWith("sk_test_")) {
    throw new Error(
      "[e2e stripe] STRIPE_SECRET_KEY must be a TEST key (sk_test_…). Refusing to touch a live Stripe account.",
    );
  }
  return new Stripe(key);
}

export interface ConnectReadiness {
  accountId: string;
  ready: boolean;
  transfers: string | undefined;
  payoutsEnabled: boolean;
  currentlyDue: string[];
  disabledReason: string | null;
}

function readiness(account: Stripe.Account): ConnectReadiness {
  const due = account.requirements?.currently_due ?? [];
  const disabledReason = account.requirements?.disabled_reason ?? null;
  return {
    accountId: account.id,
    transfers: account.capabilities?.transfers,
    payoutsEnabled: Boolean(account.payouts_enabled),
    currentlyDue: due,
    disabledReason,
    ready:
      account.capabilities?.transfers === "active" &&
      Boolean(account.payouts_enabled) &&
      due.length === 0 &&
      !disabledReason,
  };
}

async function retrieveIfUsable(stripe: Stripe, id: string): Promise<Stripe.Account | null> {
  try {
    const acct = await stripe.accounts.retrieve(id);
    if ((acct as unknown as { deleted?: boolean }).deleted) return null;
    return acct.metadata?.e2e === E2E_CONNECT_METADATA.e2e ? acct : null;
  } catch {
    return null;
  }
}

/** Cached file → metadata lookup → create (Express, prefilled with Stripe test values). */
export async function findOrCreateE2EConnectAccount(stripe = e2eStripe()): Promise<Stripe.Account> {
  if (fs.existsSync(E2E_CONNECT_CACHE_FILE)) {
    const cached = JSON.parse(fs.readFileSync(E2E_CONNECT_CACHE_FILE, "utf8")) as { accountId?: string };
    if (cached.accountId) {
      const acct = await retrieveIfUsable(stripe, cached.accountId);
      if (acct) return acct;
    }
  }
  for await (const acct of stripe.accounts.list({ limit: 100 })) {
    if (acct.metadata?.e2e === E2E_CONNECT_METADATA.e2e) {
      writeCache(acct.id);
      return acct;
    }
  }
  const created = await stripe.accounts.create({
    type: "express",
    country: "MX",
    email: "e2e-stripe-organizer@test.local",
    business_type: "individual",
    capabilities: { transfers: { requested: true } },
    business_profile: {
      mcc: "7941",
      url: "https://triboo.mx",
      name: "E2E Org",
      product_description: "Inscripciones E2E",
    },
    individual: {
      first_name: "Eedos",
      last_name: "Organizador",
      email: "e2e-stripe-organizer@test.local",
      phone: "+520000000000",
      // Stripe test DOB that auto-verifies.
      dob: { day: 1, month: 1, year: 1901 },
      address: {
        line1: "Avenida Paseo de la Reforma 222",
        city: "Cuauhtemoc",
        state: "CDMX",
        postal_code: "06600",
        country: "MX",
      },
    },
    // Stripe MX test CLABE.
    external_account: {
      object: "bank_account",
      country: "MX",
      currency: "mxn",
      account_number: "000000001234567897",
    } as unknown as Stripe.AccountCreateParams["external_account"],
    metadata: {
      ...E2E_CONNECT_METADATA,
      connect_model: "express_transfers",
      connect_dashboard: "express",
      triboo_platform: "athlete-hub",
    },
  });
  writeCache(created.id);
  return created;
}

function writeCache(accountId: string) {
  fs.mkdirSync(E2E_CACHE_DIR, { recursive: true });
  fs.writeFileSync(E2E_CONNECT_CACHE_FILE, JSON.stringify({ accountId }, null, 2));
}

export async function e2eConnectReadiness(stripe = e2eStripe()): Promise<{
  account: Stripe.Account;
  readiness: ConnectReadiness;
}> {
  const account = await findOrCreateE2EConnectAccount(stripe);
  return { account, readiness: readiness(account) };
}

export async function e2eOnboardingLink(stripe = e2eStripe()): Promise<string> {
  const account = await findOrCreateE2EConnectAccount(stripe);
  const link = await stripe.accountLinks.create({
    account: account.id,
    type: "account_onboarding",
    refresh_url: "http://localhost:8080/e2e-onboarding-refresh",
    return_url: "http://localhost:8080/e2e-onboarding-done",
  });
  return link.url;
}
