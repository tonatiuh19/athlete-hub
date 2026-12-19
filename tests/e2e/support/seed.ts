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
 *   - paid fixture (skipped with E2E_SKIP_PAID=1): a second organizer "E2E Pay Org" whose payouts are
 *     ready (cached Stripe TEST Connect account → destination charges, else verified manual SPEI
 *     payout account → platform charges), and a published "(Test Event)" mirroring the real event's
 *     payments: fee plan v2 (fee_plan_id of the real event), enabled_payment_methods ["card","oxxo"].
 *     Kept separate from the free-stage event so the existing (legacy 11% fee, no-payout) specs are
 *     unaffected.
 * Output: JSON state on stdout (consumed by global-setup.ts).
 */
import "dotenv/config";
import crypto from "node:crypto";
import mysql, { type ResultSetHeader, type RowDataPacket } from "mysql2/promise";
import { createSession } from "../../../api/index";
import { persistOrganizerConnectFromStripeAccount } from "../../../server/stripeConnect";
import { encryptSecret } from "../../../server/mercadoPago";
import {
  E2E_USER_AGENT,
  PAID_ATHLETE_KEYS,
  REAL_EVENT,
  type E2EDistanceState,
  type E2EPaidState,
  type E2EState,
  type PaidAthleteKey,
} from "./constants";
import { e2eConnectReadiness, e2eStripe } from "./stripe";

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
    const athAnswersEmail = `e2e-athans-${runId}@test.local`;
    const [athAns] = await pool.query<ResultSetHeader>(
      `INSERT INTO athletes (public_uuid, email, email_verified_at, first_name, last_name, date_of_birth, gender, country, status)
       VALUES (?,?,NOW(),'E2E','Respuestas','1995-03-15','female','MX','active')`,
      [uuid(), athAnswersEmail],
    );

    const [[admin]] = await pool.query<RowDataPacket[]>(
      "SELECT id, email FROM admins WHERE email = 'alex@disruptinglabs.com' AND status = 'active' AND deleted_at IS NULL LIMIT 1",
    );
    // Plain (non-super) admin: proves super-admin-only controls are refused. Torn down by email.
    const plainAdminEmail = `e2e-admin-${runId}@test.local`;
    const [plainAdmin] = await pool.query<ResultSetHeader>(
      `INSERT INTO admins (public_uuid, email, first_name, last_name, role, status)
       VALUES (?,?, 'E2E', 'Admin', 'admin', 'active')`,
      [uuid(), plainAdminEmail],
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
      athleteAnswersId: athAns.insertId,
      tokens: {
        athlete: await createSession("athlete", athleteId, athEmail, "127.0.0.1", E2E_USER_AGENT),
        athleteUi: await createSession("athlete", athUi.insertId, athUiEmail, "127.0.0.1", E2E_USER_AGENT),
        athleteUiMobile: await createSession("athlete", athUiMobileId, athUiMobileEmail, "127.0.0.1", E2E_USER_AGENT),
        athleteAnswers: await createSession("athlete", athAns.insertId, athAnswersEmail, "127.0.0.1", E2E_USER_AGENT),
        organizer: await createSession("organizer", mem.insertId, orgEmail, "127.0.0.1", E2E_USER_AGENT, organizerId),
        admin: admin ? await createSession("admin", Number(admin.id), String(admin.email), "127.0.0.1", E2E_USER_AGENT) : null,
        plainAdmin: await createSession("admin", plainAdmin.insertId, plainAdminEmail, "127.0.0.1", E2E_USER_AGENT),
        mirna: mirna
          ? await createSession("organizer", Number(mirna.id), String(mirna.email), "127.0.0.1", E2E_USER_AGENT, Number(mirna.organizer_id))
          : null,
      },
      adminId: admin ? Number(admin.id) : null,
      plainAdminId: plainAdmin.insertId,
      mirnaMemberId: mirna ? Number(mirna.id) : null,
      paid: process.env.E2E_SKIP_PAID === "1" ? null : await seedPaid(pool, runId, now),
      distance: await seedDistance(pool, runId, now, organizerId),
    };
    // stdout is a pipe (async on POSIX): wait for the flush, or process.exit() below truncates
    // the state line once it outgrows the 8 KB pipe buffer.
    await new Promise<void>((resolve, reject) =>
      process.stdout.write(`\n@@E2E_STATE@@${JSON.stringify(state)}\n`, (err) => (err ? reject(err) : resolve())),
    );
  } finally {
    await pool.end();
  }
}

/**
 * Distance-selection fixture (tests/e2e/distance-selection.ui.e2e.ts): two FREE published
 * "(Test Event)"s under the e2e organizer (no registration fields, no waiver):
 *   multi:  21K (Preventa closed / Regular open) · 10K · 3K · 5K sold out (capacity = sold_count)
 *           · 42K not open yet
 *   single: 10K (Preventa closed / Regular open) — one distance, so no picker / confirmation
 * Plus per-project athletes: single-checkout athlete, group buyer and the buyer's friend (account).
 */
async function seedDistance(
  pool: mysql.Pool,
  runId: string,
  now: number,
  organizerId: number,
): Promise<E2EDistanceState> {
  const windows = {
    closed: [utc(now - 10 * DAY), utc(now - 2 * DAY)],
    open: [utc(now - 2 * DAY + 1000), utc(now + 20 * DAY)],
    upcoming: [utc(now + 20 * DAY + 1000), utc(now + 50 * DAY)],
  } as const;
  type Cat = { name: string; win: keyof typeof windows; km: number; group: string | null; soldOut?: boolean };
  const insertEvent = async (kind: string, cats: Cat[]) => {
    const title = `Distancias ${kind} E2E ${runId} (Test Event)`;
    const slug = `distancias-${kind}-e2e-${runId}`;
    const [ev] = await pool.query<ResultSetHeader>(
      `INSERT INTO events (public_uuid, organizer_id, sport_type_id, slug, title, short_description, description,
         status, visibility, start_date, registration_opens_at, registration_closes_at, timezone,
         location_name, location_city, location_state, location_lat, location_lng, requires_waiver)
       VALUES (?,?,1,?,?,?,?, 'published','public', ?,?,?, 'America/Cancun',
         'Parque del Jaguar','Tulum','Quintana Roo',20.1875164,-87.4435747, 0)`,
      [
        uuid(), organizerId, slug, title, "E2E distance selection.", "<p>E2E distancias</p>",
        utc(now + 60 * DAY), utc(now - 10 * DAY), utc(now + 50 * DAY),
      ],
    );
    const categoryIds: Record<string, number> = {};
    for (const [i, c] of cats.entries()) {
      const [r] = await pool.query<ResultSetHeader>(
        `INSERT INTO event_categories (public_uuid, event_id, name, distance_km, price_cents, gender_restriction,
           min_age, sort_order, is_active, registration_opens_at, registration_closes_at, price_group,
           capacity, sold_count)
         VALUES (?,?,?,?,0, 'any', 14, ?, 1, ?, ?, ?, ?, ?)`,
        [
          uuid(), ev.insertId, c.name, c.km, i, windows[c.win][0], windows[c.win][1], c.group,
          c.soldOut ? 1 : null, c.soldOut ? 1 : 0,
        ],
      );
      categoryIds[c.name] = r.insertId;
    }
    return { eventId: ev.insertId, eventSlug: slug, eventTitle: title, categoryIds };
  };
  const multi = await insertEvent("multi", [
    { name: "21K · Preventa", win: "closed", km: 21, group: "21K" },
    { name: "21K · Regular", win: "open", km: 21, group: "21K" },
    { name: "10K", win: "open", km: 10, group: null },
    { name: "3K", win: "open", km: 3, group: null },
    { name: "5K", win: "open", km: 5, group: null, soldOut: true },
    { name: "42K", win: "upcoming", km: 42, group: null },
  ]);
  const single = await insertEvent("single", [
    { name: "10K · Preventa", win: "closed", km: 10, group: "10K" },
    { name: "10K · Regular", win: "open", km: 10, group: "10K" },
  ]);
  // Sold out = confirmed registrations reach capacity (sold_count is derived from registrations,
  // see server/registrationCounts.ts), so a holder athlete takes the single 5K spot.
  const holderEmail = `e2e-dist-holder-${runId}@test.local`;
  const [holder] = await pool.query<ResultSetHeader>(
    `INSERT INTO athletes (public_uuid, email, email_verified_at, first_name, last_name, date_of_birth, gender, country, status)
     VALUES (?,?,NOW(),'E2E','Dist holder','1990-01-15','female','MX','active')`,
    [uuid(), holderEmail],
  );
  await pool.query(
    `INSERT INTO registrations (public_uuid, event_id, event_category_id, athlete_id, registration_number,
       qr_code_token, status, price_cents, total_cents, source)
     VALUES (?,?,?,?,?,?, 'confirmed', 0, 0, 'admin')`,
    [
      uuid(), multi.eventId, multi.categoryIds["5K"], holder.insertId, `E2E-${runId}-5K`.slice(0, 30),
      crypto.randomBytes(16).toString("hex"),
    ],
  );
  const athletes = {} as E2EDistanceState["athletes"];
  for (const project of ["desktop", "mobile"] as const) {
    const row = {} as E2EDistanceState["athletes"]["desktop"];
    for (const key of ["single", "buyer", "friend"] as const) {
      const email = `e2e-dist-${key}-${project}-${runId}@test.local`;
      const [r] = await pool.query<ResultSetHeader>(
        `INSERT INTO athletes (public_uuid, email, email_verified_at, first_name, last_name, date_of_birth, gender, country, status)
         VALUES (?,?,NOW(),'E2E',?,'1990-01-15','female','MX','active')`,
        [uuid(), email, `Dist ${key} ${project}`],
      );
      row[key] = {
        id: r.insertId,
        email,
        token: await createSession("athlete", r.insertId, email, "127.0.0.1", E2E_USER_AGENT),
      };
    }
    athletes[project] = row;
  }
  const identity = {} as NonNullable<E2EDistanceState["identity"]>;
  for (const project of ["desktop", "mobile"] as const) {
    const row = {} as NonNullable<E2EDistanceState["identity"]>["desktop"];
    for (const [key, first, last, dob] of [
      ["buyer", "E2E", `Comprador ${project}`, "1980-03-10"],
      ["other", "Otra", `Persona ${project}`, "1985-07-20"],
    ] as const) {
      const email = `e2e-ident-${key}-${project}-${runId}@test.local`;
      const [r] = await pool.query<ResultSetHeader>(
        `INSERT INTO athletes (public_uuid, email, email_verified_at, first_name, last_name, date_of_birth, gender, country, status)
         VALUES (?,?,NOW(),?,?,?,'female','MX','active')`,
        [uuid(), email, first, last, dob],
      );
      row[key] = {
        id: r.insertId,
        email,
        token: await createSession("athlete", r.insertId, email, "127.0.0.1", E2E_USER_AGENT),
      };
    }
    identity[project] = row;
  }
  return { multi, single, athletes, identity };
}

/** Paid organizer + event + one athlete per paid scenario (see E2EPaidState). */
async function seedPaid(pool: mysql.Pool, runId: string, now: number): Promise<E2EPaidState> {
  const stripe = e2eStripe();
  const { account, readiness } = await e2eConnectReadiness(stripe);
  const requireConnect = process.env.E2E_REQUIRE_STRIPE_CONNECT === "1";
  if (!readiness.ready) {
    const msg =
      `[e2e seed] Stripe TEST Connect account ${readiness.accountId} is not ready ` +
      `(transfers=${readiness.transfers}, payouts_enabled=${readiness.payoutsEnabled}, ` +
      `currently_due=${readiness.currentlyDue.join(",") || "-"}, disabled_reason=${readiness.disabledReason ?? "-"}). ` +
      "Finish its one-time hosted onboarding: npm run test:e2e:stripe-onboarding";
    if (requireConnect) throw new Error(msg);
    console.warn(`${msg}\n[e2e seed] Falling back to the manual payout rail (platform charges, no transfer_data).`);
  }

  // Real event's fee plan (v2) so pricing / method fees match production checkout.
  const [[realEvent]] = await pool.query<RowDataPacket[]>(
    "SELECT fee_plan_id FROM events WHERE id = ? LIMIT 1",
    [REAL_EVENT.id],
  );
  const feePlanId = realEvent?.fee_plan_id ?? null;
  if (!feePlanId) throw new Error("[e2e seed] real event has no fee_plan_id; cannot mirror v2 pricing");

  const orgEmail = `e2e-payorg-${runId}@test.local`;
  const [org] = await pool.query<ResultSetHeader>(
    `INSERT INTO organizers (public_uuid, slug, name, email, city, country, status,
       legal_name, billing_email, payout_terms_accepted_at, payout_fee_acknowledged_at, payout_rail)
     VALUES (?,?,?,?,?,?, 'active', ?, ?, NOW(), NOW(), ?)`,
    [
      uuid(), `e2e-payorg-${runId}`, `E2E Pay Org ${runId}`, orgEmail, "Tulum", "MX",
      `E2E Pay Org ${runId} SA de CV`, orgEmail, readiness.ready ? "stripe" : "manual",
    ],
  );
  const organizerId = org.insertId;
  const [mem] = await pool.query<ResultSetHeader>(
    `INSERT INTO organizer_members (public_uuid, organizer_id, email, first_name, last_name, role, status, invited_at)
     VALUES (?,?,?,?,?,'owner','active',NOW())`,
    [uuid(), organizerId, orgEmail, "E2E", "Pagos"],
  );

  let payoutAccountId: number | null = null;
  if (readiness.ready) {
    // Same persistence real onboarding / account.updated webhooks use.
    await persistOrganizerConnectFromStripeAccount(pool, organizerId, account, "admin");
    const [[row]] = await pool.query<RowDataPacket[]>(
      "SELECT stripe_connect_status FROM organizers WHERE id = ?",
      [organizerId],
    );
    if (row?.stripe_connect_status !== "ready") {
      throw new Error(`[e2e seed] organizer Connect status is ${row?.stripe_connect_status}, expected ready`);
    }
  } else {
    const clabe = "000000001234567897";
    const [acct] = await pool.query<ResultSetHeader>(
      `INSERT INTO organizer_payout_accounts (organizer_id, nickname, holder_name, clabe_enc, clabe_last4,
         clabe_hash, bank_name, person_type, legal_name, is_default, status, submitted_at, verified_at)
       VALUES (?, 'E2E', ?, ?, ?, ?, 'STP', 'persona_moral', ?, 1, 'verified', NOW(), NOW())`,
      [
        organizerId, `E2E Pay Org ${runId}`, encryptSecret(clabe), clabe.slice(-4),
        crypto.createHash("sha256").update(clabe).digest("hex"), `E2E Pay Org ${runId} SA de CV`,
      ],
    );
    payoutAccountId = acct.insertId;
  }

  const title = `Raíces del Sol Pago E2E ${runId} (Test Event)`;
  const slug = `raices-del-sol-pago-e2e-${runId}`;
  const [ev] = await pool.query<ResultSetHeader>(
    `INSERT INTO events (public_uuid, organizer_id, sport_type_id, slug, title, short_description, description,
       status, visibility, start_date, registration_opens_at, registration_closes_at, timezone,
       location_name, location_city, location_state, location_lat, location_lng, requires_waiver,
       fee_plan_id, enabled_payment_methods)
     VALUES (?,?,1,?,?,?,?, 'published','public', ?,?,?, 'America/Cancun',
       'Parque del Jaguar','Tulum','Quintana Roo',20.1875164,-87.4435747, 0, ?, ?)`,
    [
      uuid(), organizerId, slug, title, "E2E paid checkout (Stripe test mode).", "<p>E2E pagos</p>",
      utc(now + 60 * DAY), utc(now - 10 * DAY), utc(now + 50 * DAY),
      feePlanId, JSON.stringify(["card", "oxxo"]),
    ],
  );
  const eventId = ev.insertId;

  const windows = {
    closed: [utc(now - 10 * DAY), utc(now - 2 * DAY)],
    open: [utc(now - 2 * DAY + 1000), utc(now + 20 * DAY)],
    upcoming: [utc(now + 20 * DAY + 1000), utc(now + 50 * DAY)],
  } as const;
  const cats: Array<{ name: string; price: number; win: keyof typeof windows; km: number; group: string | null }> = [
    { name: "10K · Preventa", price: 43000, win: "closed", km: 10, group: "10K" },
    { name: "10K · Regular", price: 55000, win: "open", km: 10, group: "10K" },
    { name: "10K · Extemporánea", price: 65000, win: "upcoming", km: 10, group: "10K" },
    // Sold-out handover scenario (capacity set by the spec).
    { name: "5K · Regular", price: 30000, win: "open", km: 5, group: "5K" },
    { name: "5K · Extemporánea", price: 35000, win: "upcoming", km: 5, group: "5K" },
    { name: "Medalla virtual", price: 90000, win: "open", km: 5, group: null },
    // Above Stripe's OXXO max (MX$10,000) once fees are added.
    { name: "Experiencia VIP", price: 1_200_000, win: "open", km: 21, group: null },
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
  await pool.query(
    `INSERT INTO event_registration_fields (event_id, field_key, label, field_type, options_json, is_required, sort_order, is_active, scope_type)
     VALUES (?, 'talla_playera', 'Talla de playera', 'select', ?, 1, 0, 1, 'all_categories')`,
    [eventId, JSON.stringify(["XS", "S", "M", "L", "XL", "XXL"])],
  );

  const athletes = {} as E2EPaidState["athletes"];
  for (const key of PAID_ATHLETE_KEYS as readonly PaidAthleteKey[]) {
    const email = `e2e-pay-${key.toLowerCase()}-${runId}@test.local`;
    const [r] = await pool.query<ResultSetHeader>(
      `INSERT INTO athletes (public_uuid, email, email_verified_at, first_name, last_name, date_of_birth, gender, country, status)
       VALUES (?,?,NOW(),'E2E',?,'1991-07-15','female','MX','active')`,
      [uuid(), email, `Pago ${key}`],
    );
    athletes[key] = {
      id: r.insertId,
      email,
      token: await createSession("athlete", r.insertId, email, "127.0.0.1", E2E_USER_AGENT),
    };
  }

  return {
    organizerId,
    memberId: mem.insertId,
    eventId,
    eventSlug: slug,
    eventTitle: title,
    categoryIds,
    rail: readiness.ready ? "destination" : "platform",
    stripeAccountId: readiness.ready ? account.id : null,
    payoutAccountId,
    athletes,
  };
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
