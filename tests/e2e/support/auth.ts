/**
 * Athlete auth e2e helpers (tests/e2e/athlete-auth*.e2e.ts).
 *
 * Every athlete here is `e2e-auth-<tag>-<project>-<runId>@test.local`, so the global teardown
 * (runId + `e2e-%@test.local` sweeps) deletes it with its sessions and OTP rows. OTP codes are
 * stored hashed, so specs replace the hash of the code the app just issued with a known one —
 * the same request → email → verify path a real athlete takes, minus reading the inbox.
 */
import crypto from "node:crypto";
import { expect, type APIRequestContext, type Page } from "@playwright/test";
import type { RowDataPacket } from "mysql2/promise";
import { execSql, queryRows } from "./db";
import { loadState } from "./state";

export const KNOWN_OTP = "246810";

const sha256 = (v: string) => crypto.createHash("sha256").update(v).digest("hex");

export function authEmail(tag: string, project: string): string {
  const { runId } = loadState();
  const proj = project.replace(/[^a-z0-9]/gi, "").toLowerCase().slice(0, 8);
  return `e2e-auth-${tag}-${proj}-${runId}@test.local`.toLowerCase();
}

/** Insert an active athlete (complete profile unless `complete: false`). Returns its id. */
export async function seedAuthAthlete(email: string, opts: { complete?: boolean; firstName?: string } = {}) {
  assertE2EEmail(email);
  const complete = opts.complete ?? true;
  const res = await execSql(
    `INSERT INTO athletes (public_uuid, email, email_verified_at, first_name, last_name, date_of_birth, gender, country, status)
     VALUES (?, ?, NOW(), ?, 'Auth', ?, ?, 'MX', 'active')`,
    [crypto.randomUUID(), email, opts.firstName ?? "E2E", complete ? "1992-04-12" : null, complete ? "male" : null],
  );
  return res.insertId;
}

export async function athleteByEmail(email: string) {
  const rows = await queryRows<RowDataPacket>(
    "SELECT id, first_name, last_name, date_of_birth, gender, email_verified_at FROM athletes WHERE email = ? LIMIT 1",
    [email],
  );
  return rows[0] ?? null;
}

function assertE2EEmail(email: string) {
  if (!/^e2e-auth-.+@test\.local$/.test(email)) throw new Error(`refusing to touch non-e2e athlete ${email}`);
}

/** Latest unconsumed OTP the app issued for this athlete (polls: the request may still be in flight). */
async function latestOtpId(email: string, sinceId = 0): Promise<number> {
  assertE2EEmail(email);
  let id = 0;
  await expect
    .poll(
      async () => {
        const rows = await queryRows<RowDataPacket>(
          `SELECT o.id FROM athlete_otp_codes o JOIN athletes a ON a.id = o.athlete_id
            WHERE a.email = ? AND o.consumed_at IS NULL AND o.id > ? ORDER BY o.id DESC LIMIT 1`,
          [email, sinceId],
        );
        id = Number(rows[0]?.id ?? 0);
        return id;
      },
      { timeout: 15_000, message: `no OTP issued for ${email}` },
    )
    .toBeGreaterThan(0);
  return id;
}

/** Make the code the app just emailed equal to `code`. */
export async function setKnownOtp(email: string, code = KNOWN_OTP, sinceId = 0): Promise<string> {
  const id = await latestOtpId(email, sinceId);
  await execSql("UPDATE athlete_otp_codes SET code_hash = ? WHERE id = ?", [sha256(code), id]);
  return code;
}

export async function maxOtpId(email: string): Promise<number> {
  const rows = await queryRows<RowDataPacket>(
    "SELECT COALESCE(MAX(o.id), 0) AS id FROM athlete_otp_codes o JOIN athletes a ON a.id = o.athlete_id WHERE a.email = ?",
    [email],
  );
  return Number(rows[0]?.id ?? 0);
}

/** Age every pending code of this athlete past its expiry (keeps the known hash). */
export async function expireOtps(email: string) {
  assertE2EEmail(email);
  await execSql(
    `UPDATE athlete_otp_codes o JOIN athletes a ON a.id = o.athlete_id
        SET o.expires_at = DATE_SUB(NOW(), INTERVAL 1 MINUTE)
      WHERE a.email = ? AND o.consumed_at IS NULL`,
    [email],
  );
}

/** Server-side "session expired": deactivate every athlete session (the JWT stays in the browser). */
/** Server-side expiry of an athlete's sessions; `exceptToken` keeps one (pre-minted) session alive. */
export async function revokeAthleteSessions(email: string, opts: { exceptToken?: string } = {}) {
  assertE2EEmail(email);
  let keepHash = "";
  if (opts.exceptToken) {
    const payload = JSON.parse(Buffer.from(opts.exceptToken.split(".")[1], "base64url").toString("utf8"));
    keepHash = crypto.createHash("sha256").update(String(payload.jti)).digest("hex");
  }
  await execSql(
    "UPDATE athlete_sessions s JOIN athletes a ON a.id = s.athlete_id SET s.is_active = 0 WHERE a.email = ? AND s.token_hash <> ?",
    [email, keepHash],
  );
}

/**
 * Auth endpoints are rate limited per IP (all local runs share one). Give each test its own
 * client IP on /api calls only (third-party requests such as Clerk keep their headers).
 */
export function randomTestIp(): string {
  return `198.18.${crypto.randomInt(0, 255)}.${crypto.randomInt(1, 254)}`;
}

export async function isolateRateLimit(page: Page, ip = randomTestIp()): Promise<string> {
  await page.route(/\/api\//, (route) =>
    route.fallback({ headers: { ...route.request().headers(), "x-forwarded-for": ip } }),
  );
  return ip;
}

export async function otpInputs(page: Page) {
  const first = page.locator('input[autocomplete="one-time-code"]');
  await expect(first).toBeVisible();
  return first;
}

/** Type a 6-digit code like a person (auto-submits on the 6th digit). */
export async function typeOtp(page: Page, code: string) {
  const first = await otpInputs(page);
  await first.click();
  await page.keyboard.type(code, { delay: 30 });
}

/** /login identify step → Continuar → code step for an existing athlete. */
export async function submitLoginEmail(page: Page, email: string) {
  await page.locator("#athlete-email").fill(email);
  await page.getByRole("button", { name: "Continuar", exact: true }).click();
}

/** Full email-code login from the current /login page. */
export async function loginWithOtp(page: Page, email: string, code = KNOWN_OTP) {
  const since = await maxOtpId(email);
  await submitLoginEmail(page, email);
  await otpInputs(page);
  await setKnownOtp(email, code, since);
  await typeOtp(page, code);
}

/** API-only OTP login (no browser): returns the session body /verify-otp answers with. */
export async function apiOtpSession(request: APIRequestContext, email: string, ip = randomTestIp()) {
  const headers = { "x-forwarded-for": ip };
  const since = await maxOtpId(email);
  const sent = await request.post("/api/auth/athlete/request-otp", { data: { email }, headers });
  expect(sent.status(), await sent.text()).toBe(200);
  const code = await setKnownOtp(email, KNOWN_OTP, since);
  const verified = await request.post("/api/auth/athlete/verify-otp", { data: { email, code }, headers });
  expect(verified.status(), await verified.text()).toBe(200);
  return (await verified.json()) as { token: string; athlete: Record<string, unknown>; isNew: boolean };
}

export async function athleteTokenInStorage(page: Page) {
  return page.evaluate(() => localStorage.getItem("athlete_hub_athlete_token"));
}

// ── Clerk (dev instance only) ────────────────────────────────────────────────────────────

/**
 * Real-Clerk specs run only with E2E_CLERK=1 AND development keys (pk_test_/sk_test_). They
 * never touch a production Clerk instance; @clerk/testing refuses live secret keys as well.
 */
export function clerkE2EEnabled(): { enabled: boolean; reason: string } {
  if (process.env.E2E_CLERK !== "1") return { enabled: false, reason: "set E2E_CLERK=1 to run the real-Clerk specs" };
  const pk = process.env.VITE_CLERK_PUBLISHABLE_KEY || process.env.CLERK_PUBLISHABLE_KEY || "";
  const sk = process.env.CLERK_SECRET_KEY || "";
  if (!pk.startsWith("pk_test_") || !sk.startsWith("sk_test_")) {
    return { enabled: false, reason: "Clerk dev keys (pk_test_/sk_test_) missing — never run against production Clerk" };
  }
  return { enabled: true, reason: "" };
}
