import type { Express, Request, RequestHandler, Response } from "express";
import type { Pool, RowDataPacket } from "mysql2/promise";
import { classifyCommunityField } from "../shared/eventCommunity.js";
import { dayKeyInZone } from "../shared/dailyRegistrations.js";
import {
  buildEventInsights,
  classifyInsightsField,
  declineReason,
  type DeclineReason,
  type EventInsights,
  type EventInsightsCheckout,
  type EventInsightsVisits,
  type InsightsRegistration,
} from "../shared/eventInsights.js";
import { isBotUserAgent, sanitizeCampaign, VISIT_SOURCES, type VisitSource } from "../shared/eventVisits.js";
import { normalizePriceGroup, priceGroupKey, priceTierLabel } from "../shared/priceTiers.js";
import { canOrganizerViewAnalytics } from "../shared/staffRoles.js";
import { fetchRegistrationMoney } from "./registrationMoney.js";
import { assertMemberCanAccessEvent, getOrganizerMemberRole } from "./staffPortal.js";

/** Event console › Estadísticas (aggregates only) + the anonymous visit counter behind it. */

interface AuthedRequest extends Request {
  auth?: { actor: "organizer" | "admin" | "athlete"; id: number; organizerId?: number };
}
export interface EventInsightsDeps {
  pool: Pool;
  requireOrganizer: RequestHandler;
  requireAdmin: RequestHandler;
}

const DEFAULT_TZ = "America/Mexico_City";
/** Distinct campaign names kept per event and day; later ones count under "no campaign". */
const MAX_CAMPAIGNS_PER_DAY = 50;
const PAID = `('succeeded', 'partially_refunded', 'refunded')`;

const str = (v: unknown): string | null => (v == null || String(v).trim() === "" ? null : String(v));
function iso(v: unknown): string | null {
  if (v == null) return null;
  const d = v instanceof Date ? v : new Date(/[TZ]/.test(String(v)) ? String(v) : `${String(v).replace(" ", "T")}Z`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
const dateOnly = (v: unknown): string | null => (v instanceof Date ? v.toISOString() : String(v ?? "")).slice(0, 10) || null;

type FieldKind = "city" | "state" | "age" | "country" | "shirt" | "blood";

async function loadRegistrations(pool: Pool, eventId: number) {
  const [fields] = await pool.query<RowDataPacket[]>(
    `SELECT id, field_key, label FROM event_registration_fields WHERE event_id = ? AND is_active = 1 ORDER BY sort_order, id`,
    [eventId],
  );
  const kindOf = new Map<number, FieldKind>();
  for (const f of fields) {
    const meta = { field_key: String(f.field_key), label: String(f.label) };
    const kind = classifyInsightsField(meta) ?? classifyCommunityField(meta);
    if (kind && kind !== "team") kindOf.set(Number(f.id), kind);
  }
  const kinds = new Set(kindOf.values());

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT r.id, r.event_category_id, r.status, r.created_at, r.checked_in_at, r.order_id,
            a.gender, a.date_of_birth, a.city, a.shirt_size,
            (SELECT CASE WHEN p.provider IN ('mercadopago', 'manual') THEN p.provider ELSE COALESCE(p.payment_method_type, 'card') END
             FROM payments p
             WHERE (p.id = COALESCE(o.payment_id, r.payment_id) OR (r.order_id IS NULL AND p.registration_id = r.id))
               AND p.status IN ${PAID} ORDER BY p.id DESC LIMIT 1) AS method
     FROM registrations r
     JOIN athletes a ON a.id = r.athlete_id
     LEFT JOIN registration_orders o ON o.id = r.order_id
     WHERE r.event_id = ? AND r.deleted_at IS NULL AND COALESCE(r.is_simulation, 0) = 0
     ORDER BY r.id`,
    [eventId],
  );
  const answers = new Map<number, Partial<Record<FieldKind, string>>>();
  if (kindOf.size > 0) {
    const ids = [...kindOf.keys()];
    const [vals] = await pool.query<RowDataPacket[]>(
      `SELECT v.registration_id, v.field_id, v.value_text
       FROM registration_field_values v JOIN registrations r ON r.id = v.registration_id
       WHERE r.event_id = ? AND r.status = 'confirmed' AND v.field_id IN (${ids.map(() => "?").join(",")})
         AND v.value_text IS NOT NULL`,
      [eventId, ...ids],
    );
    for (const v of vals) {
      const kind = kindOf.get(Number(v.field_id))!;
      const cur = answers.get(Number(v.registration_id)) ?? {};
      if (!cur[kind] && str(v.value_text)) cur[kind] = String(v.value_text);
      answers.set(Number(v.registration_id), cur);
    }
  }
  const money = await fetchRegistrationMoney(pool, rows.map((r) => Number(r.id)));
  const registrations: InsightsRegistration[] = rows.map((r) => {
    const ans = answers.get(Number(r.id)) ?? {};
    const m = money.get(Number(r.id));
    return {
      category_id: Number(r.event_category_id),
      confirmed: r.status === "confirmed",
      created_at: iso(r.created_at) ?? new Date(0).toISOString(),
      checked_in_at: iso(r.checked_in_at),
      gender: str(r.gender),
      date_of_birth: r.date_of_birth ? dateOnly(r.date_of_birth) : null,
      age_text: ans.age ?? null,
      city: ans.city ?? str(r.city),
      state: ans.state ?? null,
      country: ans.country ?? null,
      shirt: ans.shirt ?? str(r.shirt_size),
      blood: ans.blood ?? null,
      order_id: r.order_id != null ? Number(r.order_id) : null,
      method: str(r.method),
      paid_cents: m?.paid_cents ?? 0,
      refunded_cents: m?.refunded_cents ?? 0,
      fees_cents: (m?.triboo_fee_cents ?? 0) + (m?.processor_fee_cents ?? 0),
      net_cents: m?.net_cents ?? 0,
    };
  });
  return {
    registrations,
    asked: { location: kinds.has("state") || kinds.has("city"), shirt: kinds.has("shirt"), blood: kinds.has("blood") },
  };
}

async function loadCheckout(pool: Pool, eventId: number, since: Date | null) {
  const [people] = await pool.query<RowDataPacket[]>(
    `SELECT p.athlete_id,
            MAX(p.status IN ${PAID}) AS paid,
            MAX(p.status IN ('pending', 'processing') AND EXISTS (
              SELECT 1 FROM payment_capacity_holds h WHERE h.payment_id = p.id AND h.expires_at > UTC_TIMESTAMP())
              AND p.payment_method_type = 'oxxo') AS voucher,
            MIN(p.created_at) AS first_at
     FROM payments p
     WHERE p.event_id = ? AND p.amount_cents > 0 AND p.provider <> 'manual' AND COALESCE(p.is_simulation, 0) = 0
     GROUP BY p.athlete_id`,
    [eventId],
  );
  const [failed] = await pool.query<RowDataPacket[]>(
    `SELECT failure_code, COUNT(*) AS n FROM payments
     WHERE event_id = ? AND status = 'failed' AND provider <> 'manual' AND COALESCE(is_simulation, 0) = 0
     GROUP BY failure_code`,
    [eventId],
  );
  const failures = new Map<DeclineReason, number>();
  for (const f of failed) {
    const reason = declineReason(str(f.failure_code));
    if (reason) failures.set(reason, (failures.get(reason) ?? 0) + Number(f.n));
  }
  const paid = people.filter((p) => Number(p.paid) === 1);
  const unpaid = people.filter((p) => Number(p.paid) !== 1);
  const voucher = unpaid.filter((p) => Number(p.voucher) === 1).length;
  const checkout: EventInsightsCheckout = {
    started: people.length,
    paid: paid.length,
    voucher_open: voucher,
    not_finished: unpaid.length - voucher,
    failures: [...failures.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
  };
  const inWindow = since ? people.filter((p) => Date.parse(iso(p.first_at) ?? "") >= since.getTime()) : [];
  return { checkout, started_since: inWindow.length, paid_since: inWindow.filter((p) => Number(p.paid) === 1).length };
}

async function loadVisits(pool: Pool, eventId: number): Promise<Omit<EventInsightsVisits, "since" | "started_since" | "paid_since"> & { first_at: string | null }> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT DATE_FORMAT(visit_date, '%Y-%m-%d') AS d, source, campaign, visits, created_at
     FROM event_page_visits WHERE event_id = ?`,
    [eventId],
  );
  const days = new Map<string, number>();
  const sources = new Map<VisitSource, number>();
  const campaigns = new Map<string, number>();
  let firstAt: string | null = null;
  let total = 0;
  for (const r of rows) {
    const n = Number(r.visits);
    total += n;
    days.set(String(r.d), (days.get(String(r.d)) ?? 0) + n);
    sources.set(r.source as VisitSource, (sources.get(r.source as VisitSource) ?? 0) + n);
    if (r.campaign) campaigns.set(String(r.campaign), (campaigns.get(String(r.campaign)) ?? 0) + n);
    const at = iso(r.created_at);
    if (at && (!firstAt || at < firstAt)) firstAt = at;
  }
  const keys = [...days.keys()].sort();
  const daily: EventInsightsVisits["daily"] = [];
  if (keys.length > 0) {
    const end = Date.parse(`${keys[keys.length - 1]}T00:00:00Z`);
    for (let t = Date.parse(`${keys[0]}T00:00:00Z`); t <= end; t += 86_400_000) {
      const d = new Date(t).toISOString().slice(0, 10);
      daily.push({ date: d, visits: days.get(d) ?? 0 });
    }
  }
  return {
    first_at: firstAt,
    total,
    daily,
    sources: [...sources.entries()].map(([source, visits]) => ({ source, visits })).sort((a, b) => b.visits - a.visits),
    campaigns: [...campaigns.entries()].map(([campaign, visits]) => ({ campaign, visits })).sort((a, b) => b.visits - a.visits).slice(0, 8),
  };
}

export async function fetchEventInsights(pool: Pool, event: RowDataPacket, group: string | null): Promise<EventInsights> {
  const eventId = Number(event.id);
  const timezone = str(event.timezone) ?? DEFAULT_TZ;
  const { first_at: firstVisitAt, ...visits } = await loadVisits(pool, eventId);
  const [{ registrations, asked }, checkout, [cats], [[sponsors]]] = await Promise.all([
    loadRegistrations(pool, eventId),
    loadCheckout(pool, eventId, firstVisitAt ? new Date(firstVisitAt) : null),
    pool.query<RowDataPacket[]>(
      `SELECT id, name, price_group, price_cents, sort_order, registration_opens_at FROM event_categories WHERE event_id = ?`,
      [eventId],
    ),
    pool.query<RowDataPacket[]>(`SELECT COUNT(*) AS n FROM event_sponsors WHERE event_id = ? AND is_active = 1`, [eventId]),
  ]);
  return buildEventInsights({
    now: new Date(),
    event: {
      start_date: dateOnly(event.start_date) ?? new Date().toISOString().slice(0, 10),
      timezone,
      location_city: str(event.location_city),
      location_state: str(event.location_state),
    },
    categories: cats.map((c) => {
      const cat = { name: String(c.name), price_group: str(c.price_group) };
      const key = priceGroupKey(cat.price_group);
      return {
        id: Number(c.id),
        group_key: key ?? `cat-${c.id}`,
        group_label: normalizePriceGroup(cat.price_group) ?? cat.name,
        stage: key ? priceTierLabel(cat) : null,
        price_cents: Number(c.price_cents),
        sort_order: Number(c.sort_order ?? 0),
        opens_at: iso(c.registration_opens_at),
      };
    }),
    registrations,
    checkout: checkout.checkout,
    visits: { ...visits, since: firstVisitAt ? dayKeyInZone(new Date(firstVisitAt), timezone) : null, started_since: checkout.started_since, paid_since: checkout.paid_since },
    asked,
    sponsor_count: Number(sponsors?.n ?? 0),
    group,
  });
}

export function registerEventInsightsRoutes(app: Express, deps: EventInsightsDeps): void {
  const { pool } = deps;
  for (const [realm, requireAuth] of [["organizer", deps.requireOrganizer], ["admin", deps.requireAdmin]] as const) {
    app.get(`/api/${realm}/events/:eventId/insights`, requireAuth, async (req: AuthedRequest, res: Response, next) => {
      try {
        const eventId = Number(req.params.eventId);
        const [[event]] = Number.isInteger(eventId) && eventId > 0
          ? await pool.query<RowDataPacket[]>(
              `SELECT id, organizer_id, start_date, timezone, location_city, location_state
               FROM events WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
              [eventId],
            )
          : [[]];
        if (!event) return void res.status(404).json({ error: "Event not found" });
        if (realm === "organizer") {
          const { id, organizerId } = req.auth!;
          if (!organizerId || organizerId !== Number(event.organizer_id)) return void res.status(404).json({ error: "Event not found" });
          const role = await getOrganizerMemberRole(pool, id, organizerId);
          if (!role || !canOrganizerViewAnalytics(role)) return void res.status(403).json({ error: "Insufficient permissions for analytics" });
          if (!(await assertMemberCanAccessEvent(pool, id, organizerId, eventId))) return void res.status(404).json({ error: "Event not found" });
        }
        const group = typeof req.query.group === "string" ? req.query.group.slice(0, 80) : null;
        res.set("Cache-Control", "private, no-store").json(await fetchEventInsights(pool, event, group));
      } catch (err) {
        next(err);
      }
    });
  }

  // Anonymous counter: increments a daily total. Nothing about the visitor is stored.
  app.post("/api/events/:slug/visit", async (req: Request, res: Response) => {
    const source = String(req.body?.source ?? "") as VisitSource;
    if (!VISIT_SOURCES.includes(source)) return void res.status(400).json({ error: "Invalid source" });
    if (isBotUserAgent(req.headers["user-agent"])) return void res.status(204).end();
    try {
      const [[event]] = await pool.query<RowDataPacket[]>(
        `SELECT id, timezone FROM events
         WHERE slug = ? AND status = 'published' AND deleted_at IS NULL AND COALESCE(is_simulation, 0) = 0 LIMIT 1`,
        [String(req.params.slug)],
      );
      if (event) {
        const day = dayKeyInZone(new Date(), str(event.timezone) ?? DEFAULT_TZ);
        let campaign = sanitizeCampaign(req.body?.campaign);
        if (campaign) {
          const [[seen]] = await pool.query<RowDataPacket[]>(
            `SELECT COUNT(DISTINCT campaign) AS n, COALESCE(MAX(campaign = ?), 0) AS known
             FROM event_page_visits WHERE event_id = ? AND visit_date = ? AND campaign <> ''`,
            [campaign, event.id, day],
          );
          if (Number(seen.known) !== 1 && Number(seen.n) >= MAX_CAMPAIGNS_PER_DAY) campaign = "";
        }
        await pool.query(
          `INSERT INTO event_page_visits (event_id, visit_date, source, campaign, visits) VALUES (?, ?, ?, ?, 1)
           ON DUPLICATE KEY UPDATE visits = visits + 1`,
          [event.id, day, source, campaign],
        );
      }
    } catch (err) {
      // Counting is best effort: it must never surface on the public page.
      console.error("[visits] count failed", (err as Error)?.message ?? err);
    }
    res.status(204).end();
  });
}
