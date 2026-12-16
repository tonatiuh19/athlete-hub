/**
 * E2E seed (run by playwright globalSetup via tsx). Writes to the .env database, so every row is
 * tagged with RUN_ID and torn down by teardown.ts:
 *   - organizer + owner member  e2e-org-<run>@test.local
 *   - published "(Test Event)" with price stages relative to now:
 *       10K · Preventa  $430  closed     10K · Regular $550 open     10K · Extemporánea $650 upcoming
 *       Kids · Preventa free  closed     Kids · Regular free open    Kids · Extemporánea free upcoming
 *   - required "Talla de playera" select (all categories)
 *   - athlete e2e-ath-<run>@test.local (adult, complete profile)
 *   - sessions: athlete, organizer (test org), admin + Mirna (read-only checks of the real event)
 * Output: JSON state on stdout (consumed by global-setup.ts).
 */
import "dotenv/config";
import crypto from "node:crypto";
import mysql, { type ResultSetHeader, type RowDataPacket } from "mysql2/promise";
import { createSession } from "../../../api/index";
import { E2E_USER_AGENT, REAL_EVENT, type E2EState } from "./constants";

const uuid = () => crypto.randomUUID();
const utc = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace("T", " ");
const DAY = 86_400_000;

async function main() {
  const runId = `e2e${Date.now().toString(36)}`;
  const pool = mysql.createPool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 4000),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    ssl: { rejectUnauthorized: true },
    connectionLimit: 2,
    timezone: "+00:00",
  });
  try {
    const now = Date.now();
    const orgEmail = `e2e-org-${runId}@test.local`;
    const [org] = await pool.query<ResultSetHeader>(
      `INSERT INTO organizers (public_uuid, slug, name, email, city, country, status)
       VALUES (?,?,?,?,?,?, 'active')`,
      [uuid(), `e2e-org-${runId}`, `E2E Org ${runId}`, orgEmail, "Tulum", "MX"],
    );
    const organizerId = org.insertId;
    const [mem] = await pool.query<ResultSetHeader>(
      `INSERT INTO organizer_members (public_uuid, organizer_id, email, first_name, last_name, role, status, invited_at)
       VALUES (?,?,?,?,?,'owner','active',NOW())`,
      [uuid(), organizerId, orgEmail, "E2E", "Owner"],
    );

    const title = `Raíces del Sol E2E ${runId} (Test Event)`;
    const slug = `raices-del-sol-e2e-${runId}`;
    const [ev] = await pool.query<ResultSetHeader>(
      `INSERT INTO events (public_uuid, organizer_id, sport_type_id, slug, title, short_description, description,
         status, visibility, start_date, registration_opens_at, registration_closes_at, timezone,
         location_name, location_city, location_state, location_lat, location_lng, requires_waiver)
       VALUES (?,?,1,?,?,?,?, 'published','public', ?,?,?, 'America/Cancun',
         'Parque del Jaguar','Tulum','Quintana Roo',20.1875164,-87.4435747, 0)`,
      [
        uuid(), organizerId, slug, title,
        "E2E copy of Raíces del Sol with price stages.",
        "<p>E2E</p>",
        utc(now + 60 * DAY),
        utc(now - 10 * DAY),
        utc(now + 50 * DAY),
      ],
    );
    const eventId = ev.insertId;

    const windows = {
      closed: [utc(now - 10 * DAY), utc(now - 2 * DAY)],
      open: [utc(now - 2 * DAY + 1000), utc(now + 20 * DAY)],
      upcoming: [utc(now + 20 * DAY + 1000), utc(now + 50 * DAY)],
    } as const;
    // Festival tiers: 10K and Kids are price groups (athletes see only the current tier);
    // "Medalla virtual" is a standalone ticket that must render exactly as before (no group).
    const cats: Array<{ name: string; price: number; win: keyof typeof windows; km: number; group: string | null }> = [
      { name: "10K · Preventa", price: 43000, win: "closed", km: 10, group: "10K" },
      { name: "10K · Regular", price: 55000, win: "open", km: 10, group: "10K" },
      { name: "10K · Extemporánea", price: 65000, win: "upcoming", km: 10, group: "10K" },
      { name: "Kids · Preventa", price: 0, win: "closed", km: 1, group: "Kids" },
      { name: "Kids · Regular", price: 0, win: "open", km: 1, group: "Kids" },
      { name: "Kids · Extemporánea", price: 0, win: "upcoming", km: 1, group: "Kids" },
      { name: "Medalla virtual", price: 90000, win: "open", km: 5, group: null },
    ];
    const categoryIds: Record<string, number> = {};
    for (const [i, c] of cats.entries()) {
      const [r] = await pool.query<ResultSetHeader>(
        `INSERT INTO event_categories (public_uuid, event_id, name, distance_km, price_cents, gender_restriction,
           min_age, sort_order, is_active, registration_opens_at, registration_closes_at, price_group)
         VALUES (?,?,?,?,?, 'any', 14, ?, 1, ?, ?, ?)`,
        [uuid(), eventId, c.name, c.km, c.price, i, windows[c.win][0], windows[c.win][1], c.group],
      );
      categoryIds[c.name] = r.insertId;
    }
    // Gallery (3 images) so previews / public page must render the carousel.
    const galleryUrls = [
      "https://disruptinglabs.com/data/api/data/triboo-sport/event_image_event_3046267_media_1/main_image/6b223080749a0_1797402752.jpg",
      "https://disruptinglabs.com/data/api/data/triboo-sport/event_image_event_3046267_media_2/main_image/6b223080becf8_1797402752.jpg",
      "https://disruptinglabs.com/data/api/data/triboo-sport/event_image_event_3046267_media_3/main_image/6b223081166bc_1797402753.jpg",
    ];
    for (const [i, url] of galleryUrls.entries()) {
      await pool.query(
        `INSERT INTO media_assets (public_uuid, entity_type, entity_id, asset_type, url, alt_text, mime_type, sort_order, is_primary)
         VALUES (?, 'event', ?, 'gallery', ?, ?, 'image/jpeg', ?, ?)`,
        [uuid(), eventId, url, `E2E galería ${i + 1}`, i, i === 0 ? 1 : 0],
      );
    }

    await pool.query(
      `INSERT INTO event_registration_fields (event_id, field_key, label, field_type, options_json, is_required, sort_order, is_active, scope_type)
       VALUES (?, 'talla_playera', 'Talla de playera', 'select', ?, 1, 0, 1, 'all_categories')`,
      [eventId, JSON.stringify(["XS", "S", "M", "L", "XL", "XXL"])],
    );

    const athEmail = `e2e-ath-${runId}@test.local`;
    const [ath] = await pool.query<ResultSetHeader>(
      `INSERT INTO athletes (public_uuid, email, email_verified_at, first_name, last_name, date_of_birth, gender, country, status)
       VALUES (?,?,NOW(),'E2E','Atleta','1990-05-10','female','MX','active')`,
      [uuid(), athEmail],
    );
    const athleteId = ath.insertId;
    // Browser registration athletes, one per Playwright project (the API spec registers the first one).
    const insertAthlete = async (email: string, last: string) => {
      const [r] = await pool.query<ResultSetHeader>(
        `INSERT INTO athletes (public_uuid, email, email_verified_at, first_name, last_name, date_of_birth, gender, country, status)
         VALUES (?,?,NOW(),'E2E',?,'1988-02-20','male','MX','active')`,
        [uuid(), email, last],
      );
      return r.insertId;
    };
    const athUiEmail = `e2e-athui-${runId}@test.local`;
    const athUiMobileEmail = `e2e-athuim-${runId}@test.local`;
    const athUi = { insertId: await insertAthlete(athUiEmail, "Escritorio") };
    const athUiMobileId = await insertAthlete(athUiMobileEmail, "Movil");

    const [[admin]] = await pool.query<RowDataPacket[]>(
      "SELECT id, email FROM admins WHERE email = 'alex@disruptinglabs.com' AND status = 'active' AND deleted_at IS NULL LIMIT 1",
    );
    const [[mirna]] = await pool.query<RowDataPacket[]>(
      "SELECT id, email, organizer_id FROM organizer_members WHERE organizer_id = ? AND role = 'owner' AND deleted_at IS NULL LIMIT 1",
      [REAL_EVENT.organizerId],
    );

    const state: E2EState = {
      runId,
      organizerId,
      memberId: mem.insertId,
      eventId,
      eventSlug: slug,
      eventTitle: title,
      categoryIds,
      athleteId,
      athleteEmail: athEmail,
      athleteUiId: athUi.insertId,
      athleteUiMobileId: athUiMobileId,
      tokens: {
        athlete: await createSession("athlete", athleteId, athEmail, "127.0.0.1", E2E_USER_AGENT),
        athleteUi: await createSession("athlete", athUi.insertId, athUiEmail, "127.0.0.1", E2E_USER_AGENT),
        athleteUiMobile: await createSession("athlete", athUiMobileId, athUiMobileEmail, "127.0.0.1", E2E_USER_AGENT),
        organizer: await createSession("organizer", mem.insertId, orgEmail, "127.0.0.1", E2E_USER_AGENT, organizerId),
        admin: admin ? await createSession("admin", Number(admin.id), String(admin.email), "127.0.0.1", E2E_USER_AGENT) : null,
        mirna: mirna
          ? await createSession("organizer", Number(mirna.id), String(mirna.email), "127.0.0.1", E2E_USER_AGENT, Number(mirna.organizer_id))
          : null,
      },
      adminId: admin ? Number(admin.id) : null,
      mirnaMemberId: mirna ? Number(mirna.id) : null,
    };
    process.stdout.write(`\n@@E2E_STATE@@${JSON.stringify(state)}\n`);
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
