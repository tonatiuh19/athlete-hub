/**
 * Real Clerk (DEVELOPMENT instance only) helpers for athlete-auth.clerk.e2e.ts.
 *
 * Guarded by clerkE2EEnabled() (E2E_CLERK=1 + pk_test_/sk_test_ keys). This dev instance only
 * allows OAuth + username identifiers, so test users are created WITHOUT an email (username,
 * externalId `e2e-auth-<run>-<tag>`) and signed in with a backend sign-in token (ticket strategy) through
 * @clerk/testing, which also bypasses bot protection. Users are deleted in afterAll and swept by
 * externalId prefix in case a previous run died.
 */
import { createClerkClient } from "@clerk/backend";
import { clerk, clerkSetup } from "@clerk/testing/playwright";
import type { Page } from "@playwright/test";
import { clerkE2EEnabled } from "./auth";
import { loadState } from "./state";

const EXTERNAL_ID_PREFIX = "e2e-auth-";

function backend() {
  const { enabled, reason } = clerkE2EEnabled();
  if (!enabled) throw new Error(reason);
  return createClerkClient({ secretKey: process.env.CLERK_SECRET_KEY! });
}

/** Fetch the testing token once per worker (sets CLERK_FAPI / CLERK_TESTING_TOKEN). */
export async function setupClerkForTests() {
  const publishableKey = process.env.VITE_CLERK_PUBLISHABLE_KEY || process.env.CLERK_PUBLISHABLE_KEY;
  await clerkSetup({ publishableKey, secretKey: process.env.CLERK_SECRET_KEY, dotenv: false });
}

const created: string[] = [];

/** A Clerk user with no email address at all (as a phone-only / unverified provider would be). */
export async function createEmailLessClerkUser(tag: string): Promise<string> {
  const { runId } = loadState();
  const user = await backend().users.createUser({
    externalId: `${EXTERNAL_ID_PREFIX}${runId}-${tag}`.slice(0, 120),
    // Ticket sign-in needs an identifier; username is the only non-OAuth one this instance allows.
    username: `e2eauth_${runId}_${tag}`.replace(/[^a-z0-9_]/gi, "_").toLowerCase().slice(0, 60),
    firstName: "E2E",
    lastName: "Clerk",
  });
  created.push(user.id);
  return user.id;
}

/** Delete this run's users, plus leftovers of aborted runs (externalId prefix, >1h old). */
export async function cleanupClerkUsers() {
  const api = backend();
  for (const id of created.splice(0)) {
    await api.users.deleteUser(id).catch(() => undefined);
  }
  const { data } = await api.users.getUserList({ limit: 100, orderBy: "-created_at" });
  for (const u of data) {
    if (u.externalId?.startsWith(EXTERNAL_ID_PREFIX) && Date.now() - u.createdAt > 60 * 60 * 1000) {
      await api.users.deleteUser(u.id).catch(() => undefined);
    }
  }
}

/**
 * Sign the browser into Clerk as `userId` (ticket strategy). Call after page.goto() of a page
 * that loads Clerk; leaves the Triboo session untouched (the app's own sync does that).
 */
export async function signInClerkUser(page: Page, userId: string) {
  const token = await backend().signInTokens.createSignInToken({ userId, expiresInSeconds: 600 });
  await clerk.loaded({ page });
  await clerk.signIn({ page, signInParams: { strategy: "ticket", ticket: token.token } });
}

export async function clerkSessionId(page: Page): Promise<string | null> {
  return page.evaluate(() => window.Clerk?.session?.id ?? null);
}
