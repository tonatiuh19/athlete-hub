/**
 * Published-event edits: loads what the change rules need (event, categories, registrants), runs
 * the shared rules (shared/eventChangeImpact.ts), writes the audit row and fans out the
 * "your event changed" emails through notification_queue (never inside a transaction: the
 * 2-connection Vercel pool must not hold a connection while ~hundreds of rows are queued/sent).
 */
import { createHash } from "crypto";
import type { Pool, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import {
  defaultNotifyAthletes,
  diffCategoryPatch,
  diffEventSnapshot,
  evaluateCategoryChangeBlocks,
  evaluateEventChangeBlocks,
  normalizeChangeDateTime,
  nowUtcDigits,
  summarizeAffected,
  type AffectedSummary,
  type CategoryChangePatch,
  type CategoryChangeSnapshot,
  type ChangeBlock,
  type ChangeRegistrant,
  type EventChange,
  type EventChangeSnapshot,
} from "../shared/eventChangeImpact.js";
import { storedUtcToEventWall } from "../shared/checkInWindow.js";
import { drainQueuedEmails, enqueueEmailBatch, type BatchSender } from "./notificationDispatch.js";
import { MANAGED_PARTICIPANT_EMAIL_DOMAIN } from "../shared/participantIdentity.js";

const MANAGED_EMAIL_LIKE = `%@${MANAGED_PARTICIPANT_EMAIL_DOMAIN}`;

export const EVENT_CHANGE_NOTIFICATION_TYPE = "event_change";

export interface ImpactRegistrant extends ChangeRegistrant {
  registration_number: string;
  email: string | null;
  preferred_language: string | null;
  category_name: string;
}

export interface EventChangeContext {
  eventId: number;
  status: string;
  title: string;
  slug: string;
  timezone: string;
  organizerId: number;
  organizerName: string | null;
  organizerEmail: string | null;
  organizerPhone: string | null;
  isSimulation: boolean;
  snapshot: EventChangeSnapshot;
  categories: CategoryChangeSnapshot[];
  registrants: ImpactRegistrant[];
}

export interface ChangeImpactResult {
  changes: EventChange[];
  affected: AffectedSummary;
  blocked: ChangeBlock[];
  notify_default: boolean;
  /** Show the confirmation modal: something blocks, or registrants are affected by a change. */
  requires_confirmation: boolean;
  timezone: string;
}

const dt = (v: unknown) => normalizeChangeDateTime(v);
const num = (v: unknown) => (v == null || v === "" ? null : Number(v));

export async function loadEventChangeContext(
  pool: Pool,
  eventId: number,
): Promise<EventChangeContext | null> {
  const [[ev]] = await pool.query<RowDataPacket[]>(
    `SELECT /* event_change:event */ e.id, e.status, e.title, e.slug, e.timezone, e.organizer_id,
            e.sport_type_id, e.start_date, e.end_date, e.registration_opens_at, e.registration_closes_at,
            e.location_name, e.location_city, e.location_state, e.location_lat, e.location_lng,
            e.is_simulation, o.name AS organizer_name, o.email AS organizer_email, o.phone AS organizer_phone
     FROM events e JOIN organizers o ON o.id = e.organizer_id
     WHERE e.id = ? AND e.deleted_at IS NULL LIMIT 1`,
    [eventId],
  );
  if (!ev) return null;
  const [cats] = await pool.query<RowDataPacket[]>(
    `SELECT /* event_change:categories */ id, name, price_cents, min_age, max_age, gender_restriction,
            distance_km, is_active, registration_opens_at, registration_closes_at
     FROM event_categories WHERE event_id = ?`,
    [eventId],
  );
  const [regs] = await pool.query<RowDataPacket[]>(
    // Runners managed by the buyer have an internal address (no inbox): their notice goes to the buyer.
    `SELECT /* event_change:registrants */ r.id, r.status, r.event_category_id, r.athlete_id, r.registration_number,
            a.first_name, a.last_name,
            CASE WHEN a.email LIKE ? THEN pa.email ELSE a.email END AS email,
            a.date_of_birth, a.gender,
            CASE WHEN a.email LIKE ? THEN COALESCE(pa.preferred_language, a.preferred_language)
                 ELSE a.preferred_language END AS preferred_language,
            ec.name AS category_name
     FROM registrations r
     JOIN athletes a ON a.id = r.athlete_id
     LEFT JOIN athletes pa ON pa.id = r.purchaser_athlete_id AND pa.deleted_at IS NULL
     JOIN event_categories ec ON ec.id = r.event_category_id
     WHERE r.event_id = ? AND r.status IN ('confirmed', 'pending_payment') AND r.deleted_at IS NULL`,
    [MANAGED_EMAIL_LIKE, MANAGED_EMAIL_LIKE, eventId],
  );
  return {
    eventId,
    status: String(ev.status),
    title: String(ev.title),
    slug: String(ev.slug),
    timezone: String(ev.timezone || "America/Mexico_City"),
    organizerId: Number(ev.organizer_id),
    organizerName: ev.organizer_name ? String(ev.organizer_name) : null,
    organizerEmail: ev.organizer_email ? String(ev.organizer_email) : null,
    organizerPhone: ev.organizer_phone ? String(ev.organizer_phone) : null,
    isSimulation: Number(ev.is_simulation) === 1,
    snapshot: {
      title: String(ev.title),
      sport_type_id: Number(ev.sport_type_id),
      start_date: dt(ev.start_date),
      end_date: dt(ev.end_date),
      registration_opens_at: dt(ev.registration_opens_at),
      registration_closes_at: dt(ev.registration_closes_at),
      location_name: ev.location_name ?? null,
      location_city: ev.location_city ?? null,
      location_state: ev.location_state ?? null,
      location_lat: num(ev.location_lat),
      location_lng: num(ev.location_lng),
    },
    categories: cats.map((c) => ({
      id: Number(c.id),
      name: String(c.name),
      price_cents: Number(c.price_cents),
      min_age: num(c.min_age),
      max_age: num(c.max_age),
      gender_restriction: c.gender_restriction ? String(c.gender_restriction) : "any",
      distance_km: num(c.distance_km),
      is_active: Number(c.is_active) === 1,
      registration_opens_at: dt(c.registration_opens_at),
      registration_closes_at: dt(c.registration_closes_at),
    })),
    registrants: regs.map((r) => ({
      registration_id: Number(r.id),
      athlete_id: Number(r.athlete_id),
      category_id: Number(r.event_category_id),
      status: String(r.status) === "confirmed" ? "confirmed" : "pending_payment",
      first_name: String(r.first_name ?? ""),
      last_name: String(r.last_name ?? ""),
      date_of_birth: r.date_of_birth ?? null,
      gender: r.gender ? String(r.gender) : null,
      registration_number: String(r.registration_number ?? ""),
      email: r.email ? String(r.email) : null,
      preferred_language: r.preferred_language ? String(r.preferred_language) : null,
      category_name: String(r.category_name ?? ""),
    })),
  };
}

/** Event PATCH body (already parsed by parseEventBody) → comparable snapshot. */
export function snapshotFromEventBody(data: {
  title: string;
  sport_type_id: number;
  start_date: string;
  end_date: string | null;
  registration_opens_at: string | null;
  registration_closes_at: string | null;
  location_name: string | null;
  location_city: string | null;
  location_state: string | null;
  location_lat: number | null;
  location_lng: number | null;
}): EventChangeSnapshot {
  return {
    title: data.title,
    sport_type_id: data.sport_type_id,
    start_date: dt(data.start_date),
    end_date: dt(data.end_date),
    registration_opens_at: dt(data.registration_opens_at),
    registration_closes_at: dt(data.registration_closes_at),
    location_name: data.location_name,
    location_city: data.location_city,
    location_state: data.location_state,
    location_lat: data.location_lat,
    location_lng: data.location_lng,
  };
}

/** Category PATCH body → the subset the rules look at (`undefined` = untouched). */
export function categoryPatchFromBody(body: Record<string, unknown>): CategoryChangePatch {
  const pick = <T>(key: string, map: (v: unknown) => T): T | undefined =>
    body[key] === undefined ? undefined : map(body[key]);
  const nullableNum = (v: unknown) => (v == null || v === "" ? null : Number(v));
  return {
    name: pick("name", (v) => (v == null ? null : String(v))),
    price_cents: pick("price_cents", nullableNum),
    min_age: pick("min_age", nullableNum),
    max_age: pick("max_age", nullableNum),
    gender_restriction: pick("gender_restriction", (v) => (v == null ? null : String(v))),
    distance_km: pick("distance_km", nullableNum),
    is_active: pick("is_active", (v) => (v == null ? null : Boolean(v))),
    registration_opens_at: pick("registration_opens_at", (v) => dt(v)),
    registration_closes_at: pick("registration_closes_at", (v) => dt(v)),
  };
}

function finish(
  ctx: EventChangeContext,
  changes: EventChange[],
  affected: AffectedSummary,
  blocked: ChangeBlock[],
): ChangeImpactResult {
  const anyone = affected.confirmed + affected.pending > 0;
  return {
    changes,
    affected,
    blocked,
    notify_default: affected.confirmed > 0 && defaultNotifyAthletes(changes),
    requires_confirmation: blocked.length > 0 || (changes.length > 0 && anyone),
    timezone: ctx.timezone,
  };
}

export function computeEventImpact(
  ctx: EventChangeContext,
  next: EventChangeSnapshot,
  nowUtc: string = nowUtcDigits(),
): ChangeImpactResult {
  const changes = diffEventSnapshot(ctx.snapshot, next);
  const blocked =
    changes.length === 0
      ? []
      : evaluateEventChangeBlocks({
          prev: ctx.snapshot,
          next,
          categories: ctx.categories,
          registrants: ctx.registrants,
          nowUtc,
        });
  return finish(ctx, changes, summarizeAffected(ctx.registrants), blocked);
}

export function computeCategoryImpact(
  ctx: EventChangeContext,
  categoryId: number,
  patch: CategoryChangePatch,
  isDelete: boolean,
): ChangeImpactResult | null {
  const category = ctx.categories.find((c) => c.id === categoryId);
  if (!category) return null;
  const registrants = ctx.registrants.filter((r) => r.category_id === categoryId);
  const changes = diffCategoryPatch(category, patch, isDelete);
  const blocked =
    changes.length === 0
      ? []
      : evaluateCategoryChangeBlocks({
          category,
          patch,
          isDelete,
          registrants,
          eventStart: ctx.snapshot.start_date ?? nowUtcDigits(),
        });
  return finish(ctx, changes, summarizeAffected(ctx.registrants, categoryId), blocked);
}

export async function recordPublishedChangeAudit(
  pool: Pool,
  opts: {
    actorType: "admin" | "organizer_member";
    actorId: number;
    action: string;
    entityType: "event" | "event_category";
    entityId: number;
    eventId: number;
    changes: EventChange[];
    affected: AffectedSummary;
    notifyRequested: boolean;
    forcedOverrides: ChangeBlock[];
    ipAddress: string | null;
  },
): Promise<number> {
  const [res] = await pool.query<ResultSetHeader>(
    `INSERT INTO audit_logs (actor_type, actor_id, action, entity_type, entity_id, metadata_json, ip_address)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      opts.actorType,
      opts.actorId,
      opts.action,
      opts.entityType,
      opts.entityId,
      JSON.stringify({
        event_id: opts.eventId,
        changes: opts.changes,
        affected_confirmed: opts.affected.confirmed,
        affected_pending: opts.affected.pending,
        notify_requested: opts.notifyRequested,
        notified_count: 0,
        forced: opts.forcedOverrides.length > 0,
        forced_overrides: opts.forcedOverrides,
      }),
      opts.ipAddress ? opts.ipAddress.slice(0, 45) : null,
    ],
  );
  return Number(res.insertId);
}

async function setAuditNotifiedCount(pool: Pool, auditId: number, count: number) {
  await pool.query<ResultSetHeader>(
    `UPDATE audit_logs SET metadata_json = JSON_SET(metadata_json, '$.notified_count', ?) WHERE id = ?`,
    [count, auditId],
  );
}

// ── Email rendering ─────────────────────────────────────────────────────────────────────────

export type ChangeEmailLocale = "es" | "en";

export interface EventChangedEmailParams {
  locale: ChangeEmailLocale;
  firstName: string;
  eventTitle: string;
  categoryName: string;
  registrationNumber: string;
  changes: Array<{ label: string; old: string; new: string }>;
  /** Current (post-change) event date line in the event timezone. */
  whenLine: string | null;
  whereLine: string | null;
  mapUrl: string | null;
  passUrl: string;
  eventUrl: string;
  organizerName: string | null;
  organizerEmail: string | null;
  organizerPhone: string | null;
  appUrl: string;
  isSimulation?: boolean;
}

export type EventChangedEmailBuilder = (p: EventChangedEmailParams) => {
  subject: string;
  html: string;
  text: string;
};

const FIELD_LABELS: Record<ChangeEmailLocale, Record<string, string>> = {
  es: {
    title: "Nombre del evento",
    sport_type_id: "Deporte",
    start_date: "Fecha y hora de inicio",
    end_date: "Fecha y hora de término",
    location_name: "Lugar",
    location_city: "Ciudad",
    location_state: "Estado",
    location_coords: "Punto en el mapa",
    registration_opens_at: "Apertura de inscripciones",
    registration_closes_at: "Cierre de inscripciones",
    category_name: "Nombre de la categoría",
    category_price_cents: "Precio",
    category_min_age: "Edad mínima",
    category_max_age: "Edad máxima",
    category_gender_restriction: "Rama",
    category_distance_km: "Distancia (km)",
    category_registration_opens_at: "Apertura de la etapa",
    category_registration_closes_at: "Cierre de la etapa",
    category_is_active: "Disponibilidad",
    category_deleted: "Categoría",
  },
  en: {
    title: "Event name",
    sport_type_id: "Sport",
    start_date: "Start date & time",
    end_date: "End date & time",
    location_name: "Venue",
    location_city: "City",
    location_state: "State",
    location_coords: "Map pin",
    registration_opens_at: "Registration opens",
    registration_closes_at: "Registration closes",
    category_name: "Category name",
    category_price_cents: "Price",
    category_min_age: "Minimum age",
    category_max_age: "Maximum age",
    category_gender_restriction: "Division",
    category_distance_km: "Distance (km)",
    category_registration_opens_at: "Stage opens",
    category_registration_closes_at: "Stage closes",
    category_is_active: "Availability",
    category_deleted: "Category",
  },
};

export function formatEventDateTime(
  utcDigits: string | null,
  timeZone: string,
  locale: ChangeEmailLocale,
): string | null {
  if (!utcDigits) return null;
  const wall = storedUtcToEventWall(utcDigits, timeZone);
  const d = new Date(`${wall.replace(" ", "T")}Z`);
  if (Number.isNaN(d.getTime())) return wall;
  const formatted = new Intl.DateTimeFormat(locale === "en" ? "en-US" : "es-MX", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: locale === "en",
  }).format(d);
  return formatted;
}

function formatValue(
  c: EventChange,
  value: string | null,
  locale: ChangeEmailLocale,
  timeZone: string,
  sportNames: Map<number, string>,
): string {
  const none = locale === "en" ? "—" : "—";
  if (value == null || value === "") return none;
  switch (c.kind) {
    case "datetime":
      return formatEventDateTime(value, timeZone, locale) ?? none;
    case "money": {
      const cents = Number(value);
      return cents === 0
        ? locale === "en" ? "Free" : "Gratis"
        : `$${(cents / 100).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MXN`;
    }
    case "sport":
      return sportNames.get(Number(value)) ?? value;
    case "gender": {
      const labels: Record<string, [string, string]> = {
        any: ["Mixta", "Open"],
        male: ["Varonil", "Men"],
        female: ["Femenil", "Women"],
      };
      const pair = labels[value];
      return pair ? (locale === "en" ? pair[1] : pair[0]) : value;
    }
    case "boolean":
      return value === "1"
        ? locale === "en" ? "Available" : "Disponible"
        : locale === "en" ? "Unavailable" : "No disponible";
    default:
      return value;
  }
}

export function mapUrlFor(snapshot: EventChangeSnapshot): string | null {
  if (snapshot.location_lat != null && snapshot.location_lng != null) {
    return `https://www.google.com/maps/search/?api=1&query=${snapshot.location_lat},${snapshot.location_lng}`;
  }
  const q = [snapshot.location_name, snapshot.location_city, snapshot.location_state].filter(Boolean).join(", ");
  return q ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}` : null;
}

export function renderEventChangedEmail(
  build: EventChangedEmailBuilder,
  opts: {
    ctx: EventChangeContext;
    next: EventChangeSnapshot;
    changes: EventChange[];
    registrant: ImpactRegistrant;
    sportNames: Map<number, string>;
    appUrl: string;
  },
) {
  const { ctx, next, changes, registrant, sportNames, appUrl } = opts;
  const locale: ChangeEmailLocale = registrant.preferred_language === "en" ? "en" : "es";
  const labels = FIELD_LABELS[locale];
  const base = appUrl.replace(/\/$/, "");
  const where = [next.location_name, next.location_city, next.location_state].filter(Boolean).join(", ");
  return build({
    locale,
    firstName: registrant.first_name || (locale === "en" ? "Athlete" : "Atleta"),
    eventTitle: next.title,
    categoryName: registrant.category_name,
    registrationNumber: registrant.registration_number,
    changes: changes.map((c) => ({
      label:
        c.category_name && c.field.startsWith("category_")
          ? `${labels[c.field] ?? c.field} · ${c.category_name}`
          : (labels[c.field] ?? c.field),
      old: formatValue(c, c.old, locale, ctx.timezone, sportNames),
      new: formatValue(c, c.new, locale, ctx.timezone, sportNames),
    })),
    whenLine: formatEventDateTime(next.start_date, ctx.timezone, locale),
    whereLine: where || null,
    mapUrl: mapUrlFor(next),
    // Same deep link as the confirmation email: login (if needed) → this athlete's pass.
    passUrl: `${base}/login?${new URLSearchParams({
      ...(registrant.email ? { email: registrant.email } : {}),
      returnTo: `/portal/registrations?qr=${registrant.registration_id}`,
    }).toString()}`,
    eventUrl: `${base}/events/${ctx.slug}`,
    organizerName: ctx.organizerName,
    organizerEmail: ctx.organizerEmail,
    organizerPhone: ctx.organizerPhone,
    appUrl,
    isSimulation: ctx.isSimulation,
  });
}

async function loadSportNames(pool: Pool, changes: EventChange[]): Promise<Map<number, string>> {
  const ids = changes
    .filter((c) => c.kind === "sport")
    .flatMap((c) => [c.old, c.new])
    .map(Number)
    .filter((n) => Number.isFinite(n) && n > 0);
  if (ids.length === 0) return new Map();
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT id, name FROM sport_types WHERE id IN (${ids.map(() => "?").join(", ")})`,
    ids,
  );
  return new Map(rows.map((r) => [Number(r.id), String(r.name)]));
}

/** A retry of the same change inside this window is a duplicate; later, it's a new notice. */
export const EVENT_CHANGE_DEDUPE_MINUTES = 30;

export function eventChangeDedupeKey(
  eventId: number,
  categoryId: number | null,
  changes: EventChange[],
): string {
  return createHash("sha256")
    .update(JSON.stringify({ eventId, categoryId, changes }))
    .digest("hex")
    .slice(0, 24);
}

/** In-request drain budget: the rest is sent by /api/cron/notification-queue. */
export const IN_REQUEST_DRAIN_BUDGET_MS = 8_000;

/**
 * Queue one email per confirmed registration in scope (whole event, or one category), then send
 * what fits in the in-request budget. Called AFTER the edit is committed.
 */
export async function notifyRegistrantsOfChange(
  pool: Pool,
  deps: { build: EventChangedEmailBuilder; sendBatch: BatchSender | null; appUrl: string },
  opts: {
    ctx: EventChangeContext;
    next: EventChangeSnapshot;
    changes: EventChange[];
    auditId: number;
    categoryId?: number;
  },
): Promise<{ queued: number; sent: number }> {
  const recipients = opts.ctx.registrants.filter(
    (r) =>
      r.status === "confirmed" &&
      r.email &&
      (opts.categoryId == null || r.category_id === opts.categoryId),
  );
  if (recipients.length === 0 || opts.changes.length === 0) return { queued: 0, sent: 0 };
  const sportNames = await loadSportNames(pool, opts.changes);
  const queued = await enqueueEmailBatch(pool, {
    type: EVENT_CHANGE_NOTIFICATION_TYPE,
    // Dedupe on WHAT changed (event + scope + diff), not on the request: a retried or
    // double-submitted save writes a new audit row but must not email everyone twice.
    keyField: "change_key",
    keyValue: eventChangeDedupeKey(opts.ctx.eventId, opts.categoryId ?? null, opts.changes),
    dedupeWindowMinutes: EVENT_CHANGE_DEDUPE_MINUTES,
    subKeyField: "registration_id",
    emails: recipients.map((r) => {
      const mail = renderEventChangedEmail(deps.build, {
        ctx: opts.ctx,
        next: opts.next,
        changes: opts.changes,
        registrant: r,
        sportNames,
        appUrl: deps.appUrl,
      });
      return {
        recipientType: "athlete" as const,
        recipientId: r.athlete_id,
        toAddress: r.email!,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
        payload: {
          type: EVENT_CHANGE_NOTIFICATION_TYPE,
          registration_id: r.registration_id,
          event_id: opts.ctx.eventId,
          change_id: opts.auditId,
        },
      };
    }),
  });
  await setAuditNotifiedCount(pool, opts.auditId, queued);
  let sent = 0;
  if (deps.sendBatch) {
    const result = await drainQueuedEmails(pool, deps.sendBatch, {
      types: [EVENT_CHANGE_NOTIFICATION_TYPE],
      budgetMs: IN_REQUEST_DRAIN_BUDGET_MS,
    }).catch(() => ({ sent: 0 }));
    sent = result.sent;
  }
  return { queued, sent };
}
