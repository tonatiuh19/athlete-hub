/**
 * `npm run test:e2e:stripe-onboarding` — prints the cached E2E Connect account status and, when it
 * is not ready yet, a fresh Stripe-hosted onboarding link to finish ONCE by hand (Stripe test mode:
 * "Use test phone number", SMS code 000000, test ID / bank options). Not automated: the hosted page
 * has a CAPTCHA.
 */
import { e2eConnectReadiness, e2eOnboardingLink } from "./stripe";

async function main() {
  const { readiness } = await e2eConnectReadiness();
  console.log("[e2e stripe] connected account", JSON.stringify(readiness, null, 2));
  if (readiness.ready) {
    console.log("\nReady: the paid suite will use destination charges (transfer_data + application_fee).");
    return;
  }
  console.log(`\nNot ready yet. Finish onboarding here (link is single-use, re-run for a new one):\n\n${await e2eOnboardingLink()}\n`);
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
