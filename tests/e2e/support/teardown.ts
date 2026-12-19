/**
 * E2E teardown (playwright globalTeardown via tsx). Removes everything seed.ts created, in FK order:
 *   payments (RESTRICT on athletes) → registrations + orders (RESTRICT on categories) → event (cascade)
 *   → athlete sessions + athlete → member sessions + member → organizer → every e2e-tagged session
 * (incl. the admin / Mirna read-only sessions). Usage: tsx teardown.ts <state.json>
 */
import "dotenv/config";
import fs from "node:fs";
import mysql from "mysql2/promise";
import { E2E_USER_AGENT, type E2EState } from "./constants";
import { e2eStripe } from "./stripe";

const counts: Record<string, number> = {};

async function main() {
  const file = process.argv[2];
  if (!file || !fs.existsSync(file)) {
    console.log("[e2e teardown] no state file; only clearing e2e sessions");
  }
  const state: E2EState | null = file && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
  const pool = mysql.createPool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 4000),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    ssl: { rejectUnauthorized: true },
    connectionLimit: 1,
    timezone: "+00:00",
  });
  const run = async (label: string, sql: string, params: unknown[] = []) => {
    const [r] = await pool.query<mysql.ResultSetHeader>(sql, params);
    counts[label] = (counts[label] ?? 0) + r.affectedRows;
  };
  try {
    if (state?.paid) await teardownPaid(state, run, pool);
    if (state?.distance) {
      // Free distance-selection events (same e2e organizer → must go before the organizer row).
      const ids = [state.distance.multi.eventId, state.distance.single.eventId];
      await run("payments(distance)", "DELETE FROM payments WHERE event_id IN (?)", [ids]);
      await run(
        "audit_logs(distance)",
        `DELETE FROM audit_logs WHERE entity_type = 'registration'
           AND (entity_id IN (SELECT id FROM registrations WHERE event_id IN (?))
                OR JSON_EXTRACT(metadata_json, '$.event_id') IN (?))`,
        [ids, ids],
      );
      await run("registrations(distance)", "DELETE FROM registrations WHERE event_id IN (?)", [ids]);
      await run("registration_orders(distance)", "DELETE FROM registration_orders WHERE event_id IN (?)", [ids]);
      await run(
        "events(distance)",
        "DELETE FROM events WHERE id IN (?) AND organizer_id = ? AND title LIKE '%(Test Event)'",
        [ids, state.organizerId],
      );
      // Athletes are e2e-dist-*-<runId>@test.local → removed by the run-wide athlete sweep below.
    }
    if (state) {
      await run("payments", "DELETE FROM payments WHERE event_id = ? OR athlete_id IN (?, ?, ?)", [state.eventId, state.athleteId, state.athleteUiId, state.athleteUiMobileId]);
      // Staff edits of registration answers (audit rows reference the registration / event id).
      await run(
        "audit_logs",
        `DELETE FROM audit_logs WHERE entity_type = 'registration'
           AND (entity_id IN (SELECT id FROM registrations WHERE event_id = ?)
                OR JSON_EXTRACT(metadata_json, '$.event_id') = ?)`,
        [state.eventId, state.eventId],
      );
      // Published-event edit audits (event / category saves) + the organizer permission toggles.
      await run(
        "audit_logs(event changes)",
        `DELETE FROM audit_logs WHERE (entity_type IN ('event', 'event_category')
             AND JSON_EXTRACT(metadata_json, '$.event_id') = ?)
           OR (entity_type = 'organizer' AND entity_id = ?)`,
        [state.eventId, state.organizerId],
      );
      // registrations → event_categories is RESTRICT, so they go before the event cascade.
      await run("registrations", "DELETE FROM registrations WHERE event_id = ?", [state.eventId]);
      await run("registration_orders", "DELETE FROM registration_orders WHERE event_id = ?", [state.eventId]);
      await run("media_assets", "DELETE FROM media_assets WHERE entity_type = 'event' AND entity_id = ?", [state.eventId]);
      await run("events", "DELETE FROM events WHERE id = ? AND organizer_id = ? AND title LIKE '%(Test Event)'", [state.eventId, state.organizerId]);
      await run("athlete_sessions", "DELETE FROM athlete_sessions WHERE athlete_id IN (?, ?, ?)", [state.athleteId, state.athleteUiId, state.athleteUiMobileId]);
      await run("athletes", "DELETE FROM athletes WHERE id IN (?, ?, ?) AND email LIKE '%@test.local'", [state.athleteId, state.athleteUiId, state.athleteUiMobileId]);
      // Guests a group order may have created (e2e-guest-<run>@test.local).
      const runLike = `%${state.runId}@test.local`;
      await run("payments(run)", "DELETE p FROM payments p JOIN athletes a ON a.id = p.athlete_id WHERE a.email LIKE ?", [runLike]);
      await run("athlete_sessions(run)", "DELETE s FROM athlete_sessions s JOIN athletes a ON a.id = s.athlete_id WHERE a.email LIKE ?", [runLike]);
      await run("athletes(run)", "DELETE FROM athletes WHERE email LIKE ?", [runLike]);
      // Runners managed by the buyer have internal addresses; e2e ones carry E2E<runId> in the last name.
      const managedLike = "%@managed.triboosport.invalid";
      const managedName = `%E2E${state.runId}%`;
      await run(
        "payments(managed run)",
        "DELETE p FROM payments p JOIN athletes a ON a.id = p.athlete_id WHERE a.email LIKE ? AND a.last_name LIKE ?",
        [managedLike, managedName],
      );
      await run(
        "registrations(managed run)",
        "DELETE r FROM registrations r JOIN athletes a ON a.id = r.athlete_id WHERE a.email LIKE ? AND a.last_name LIKE ?",
        [managedLike, managedName],
      );
      await run("athletes(managed run)", "DELETE FROM athletes WHERE email LIKE ? AND last_name LIKE ?", [
        managedLike,
        managedName,
      ]);
      await run("organizer_sessions", "DELETE FROM organizer_sessions WHERE organizer_member_id = ?", [state.memberId]);
      await run("organizer_members", "DELETE FROM organizer_members WHERE organizer_id = ? AND email LIKE '%@test.local'", [state.organizerId]);
      await run("organizers", "DELETE FROM organizers WHERE id = ? AND email LIKE '%@test.local'", [state.organizerId]);
    }
    await sweepOrphans(run, pool);
    // Emails the app queued for e2e accounts (confirmation emails, resend tests) and the signed
    // webhook events specs post directly (evt_e2e_*).
    await run("notification_queue(e2e)", "DELETE FROM notification_queue WHERE to_address LIKE 'e2e-%@test.local'");
    await run("stripe_webhook_events(e2e)", "DELETE FROM stripe_webhook_events WHERE stripe_event_id LIKE 'evt_e2e_%'");
    await run("admin_sessions(e2e)", "DELETE FROM admin_sessions WHERE user_agent = ?", [E2E_USER_AGENT]);
    // Seeded plain admins (sessions above are already gone); audits they wrote go first.
    await run(
      "audit_logs(e2e admins)",
      "DELETE l FROM audit_logs l JOIN admins a ON a.id = l.actor_id WHERE l.actor_type = 'admin' AND a.email LIKE 'e2e-%@test.local'",
    );
    await run("admins(e2e)", "DELETE FROM admins WHERE email LIKE 'e2e-%@test.local'");
    await run("organizer_sessions(e2e)", "DELETE FROM organizer_sessions WHERE user_agent = ?", [E2E_USER_AGENT]);
    await run("athlete_sessions(e2e)", "DELETE FROM athlete_sessions WHERE user_agent = ?", [E2E_USER_AGENT]);
    console.log("[e2e teardown]", JSON.stringify(counts));
  } finally {
    await pool.end();
  }
}

/**
 * Leftovers of aborted runs (seed crashed before writing state, killed runner…): every organizer /
 * athlete with an e2e-*@test.local email and their "(Test Event)" events. Never matches real data.
 */
async function sweepOrphans(
  run: (label: string, sql: string, params?: unknown[]) => Promise<void>,
  pool: mysql.Pool,
) {
  const [orgs] = await pool.query<mysql.RowDataPacket[]>(
    "SELECT id FROM organizers WHERE email LIKE 'e2e-%@test.local'",
  );
  const orgIds = orgs.map((o) => Number(o.id));
  const [evs] = orgIds.length
    ? await pool.query<mysql.RowDataPacket[]>(
        "SELECT id FROM events WHERE organizer_id IN (?) AND title LIKE '%(Test Event)'",
        [orgIds],
      )
    : [[] as mysql.RowDataPacket[]];
  const eventIds = evs.map((e) => Number(e.id));
  const [aths] = await pool.query<mysql.RowDataPacket[]>(
    "SELECT id FROM athletes WHERE email LIKE 'e2e-%@test.local'",
  );
  const athleteIds = aths.map((a) => Number(a.id));
  if (!orgIds.length && !athleteIds.length) return;
  const ev = eventIds.length ? eventIds : [0];
  const at = athleteIds.length ? athleteIds : [0];
  const og = orgIds.length ? orgIds : [0];
  await run("sweep:payments", "DELETE FROM payments WHERE event_id IN (?) OR athlete_id IN (?) OR organizer_id IN (?)", [ev, at, og]);
  await run(
    "sweep:audit_logs",
    `DELETE FROM audit_logs WHERE entity_type = 'registration'
       AND (entity_id IN (SELECT id FROM registrations WHERE event_id IN (?) OR athlete_id IN (?))
            OR JSON_EXTRACT(metadata_json, '$.event_id') IN (?))`,
    [ev, at, ev],
  );
  await run("sweep:registrations", "DELETE FROM registrations WHERE event_id IN (?) OR athlete_id IN (?)", [ev, at]);
  await run("sweep:registration_orders", "DELETE FROM registration_orders WHERE event_id IN (?)", [ev]);
  await run("sweep:media_assets", "DELETE FROM media_assets WHERE entity_type = 'event' AND entity_id IN (?)", [ev]);
  await run(
    "sweep:audit_logs(event changes)",
    `DELETE FROM audit_logs WHERE (entity_type IN ('event', 'event_category')
         AND JSON_EXTRACT(metadata_json, '$.event_id') IN (?))
       OR (entity_type = 'organizer' AND entity_id IN (?))`,
    [ev, og],
  );
  await run("sweep:events", "DELETE FROM events WHERE id IN (?)", [ev]);
  await run("sweep:athlete_sessions", "DELETE FROM athlete_sessions WHERE athlete_id IN (?)", [at]);
  await run("sweep:athletes", "DELETE FROM athletes WHERE id IN (?) AND email LIKE 'e2e-%@test.local'", [at]);
  await run("sweep:organizer_payout_accounts", "DELETE FROM organizer_payout_accounts WHERE organizer_id IN (?)", [og]);
  await run("sweep:organizer_sessions", "DELETE s FROM organizer_sessions s JOIN organizer_members m ON m.id = s.organizer_member_id WHERE m.organizer_id IN (?)", [og]);
  await run("sweep:organizer_members", "DELETE FROM organizer_members WHERE organizer_id IN (?) AND email LIKE '%@test.local'", [og]);
  await run("sweep:organizers", "DELETE FROM organizers WHERE id IN (?) AND email LIKE 'e2e-%@test.local'", [og]);
}

/**
 * Paid fixture: Stripe side first (cancel open PaymentIntents, delete test customers, collect the
 * webhook event ids we caused), then DB rows in FK order. The cached Connect account is KEPT (it
 * is only referenced by the organizer row, which is deleted).
 */
async function teardownPaid(
  state: E2EState,
  run: (label: string, sql: string, params?: unknown[]) => Promise<void>,
  pool: mysql.Pool,
) {
  const paid = state.paid!;
  const athleteIds = Object.values(paid.athletes).map((a) => a.id);
  const runLike = `%${state.runId}@test.local`;
  const stripe = e2eStripe();

  const [pays] = await pool.query<mysql.RowDataPacket[]>(
    `SELECT stripe_payment_intent_id FROM payments WHERE event_id = ? AND stripe_payment_intent_id IS NOT NULL`,
    [paid.eventId],
  );
  for (const p of pays) {
    try {
      const pi = await stripe.paymentIntents.retrieve(String(p.stripe_payment_intent_id));
      if (["requires_payment_method", "requires_confirmation", "requires_action"].includes(pi.status)) {
        await stripe.paymentIntents.cancel(pi.id);
      }
    } catch {
      /* already final / missing */
    }
  }
  const [custs] = await pool.query<mysql.RowDataPacket[]>(
    `SELECT DISTINCT stripe_customer_id FROM athletes
     WHERE stripe_customer_id IS NOT NULL AND (id IN (?) OR email LIKE ?)`,
    [athleteIds, runLike],
  );
  let customers = 0;
  for (const c of custs) {
    try {
      await stripe.customers.del(String(c.stripe_customer_id));
      customers++;
    } catch {
      /* gone */
    }
  }
  counts["stripe_customers"] = customers;

  // Webhook bookkeeping rows for events about this run's PaymentIntents (+ the signature ping).
  const eventIds: string[] = state.webhookPingId ? [state.webhookPingId] : [];
  if (state.startedAt) {
    for await (const ev of stripe.events.list({ created: { gte: state.startedAt }, limit: 100 })) {
      const obj = ev.data.object as { object?: string; metadata?: Record<string, string> };
      if (obj?.object === "payment_intent" && obj.metadata?.event_id === String(paid.eventId)) {
        eventIds.push(ev.id);
      }
    }
  }
  if (eventIds.length) {
    await run("stripe_webhook_events", "DELETE FROM stripe_webhook_events WHERE stripe_event_id IN (?)", [eventIds]);
  }

  // payment_capacity_holds cascade with payments; delete explicitly anyway for the count.
  await run(
    "payment_capacity_holds",
    "DELETE h FROM payment_capacity_holds h JOIN payments p ON p.id = h.payment_id WHERE p.event_id = ? OR p.athlete_id IN (?)",
    [paid.eventId, athleteIds],
  );
  await run("discount_code_reservations", "DELETE r FROM discount_code_reservations r JOIN payments p ON p.public_uuid = r.payment_public_uuid WHERE p.event_id = ?", [paid.eventId]);
  await run("payments(paid)", "DELETE FROM payments WHERE event_id = ? OR athlete_id IN (?)", [paid.eventId, athleteIds]);
  await run("registrations(paid)", "DELETE FROM registrations WHERE event_id = ?", [paid.eventId]);
  await run("registration_orders(paid)", "DELETE FROM registration_orders WHERE event_id = ?", [paid.eventId]);
  await run("events(paid)", "DELETE FROM events WHERE id = ? AND organizer_id = ? AND title LIKE '%(Test Event)'", [paid.eventId, paid.organizerId]);
  await run("athlete_sessions(paid)", "DELETE FROM athlete_sessions WHERE athlete_id IN (?)", [athleteIds]);
  await run("athletes(paid)", "DELETE FROM athletes WHERE id IN (?) AND email LIKE '%@test.local'", [athleteIds]);
  await run("organizer_payout_accounts", "DELETE FROM organizer_payout_accounts WHERE organizer_id = ?", [paid.organizerId]);
  await run("organizer_sessions(paid)", "DELETE FROM organizer_sessions WHERE organizer_member_id = ?", [paid.memberId]);
  await run("organizer_members(paid)", "DELETE FROM organizer_members WHERE organizer_id = ? AND email LIKE '%@test.local'", [paid.organizerId]);
  await run("organizers(paid)", "DELETE FROM organizers WHERE id = ? AND email LIKE '%@test.local'", [paid.organizerId]);
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
