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
  const counts: Record<string, number> = {};
  const run = async (label: string, sql: string, params: unknown[] = []) => {
    const [r] = await pool.query<mysql.ResultSetHeader>(sql, params);
    counts[label] = (counts[label] ?? 0) + r.affectedRows;
  };
  try {
    if (state) {
      await run("payments", "DELETE FROM payments WHERE event_id = ? OR athlete_id IN (?, ?, ?)", [state.eventId, state.athleteId, state.athleteUiId, state.athleteUiMobileId]);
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
      await run("organizer_sessions", "DELETE FROM organizer_sessions WHERE organizer_member_id = ?", [state.memberId]);
      await run("organizer_members", "DELETE FROM organizer_members WHERE organizer_id = ? AND email LIKE '%@test.local'", [state.organizerId]);
      await run("organizers", "DELETE FROM organizers WHERE id = ? AND email LIKE '%@test.local'", [state.organizerId]);
    }
    await run("admin_sessions(e2e)", "DELETE FROM admin_sessions WHERE user_agent = ?", [E2E_USER_AGENT]);
    await run("organizer_sessions(e2e)", "DELETE FROM organizer_sessions WHERE user_agent = ?", [E2E_USER_AGENT]);
    await run("athlete_sessions(e2e)", "DELETE FROM athlete_sessions WHERE user_agent = ?", [E2E_USER_AGENT]);
    console.log("[e2e teardown]", JSON.stringify(counts));
  } finally {
    await pool.end();
  }
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
