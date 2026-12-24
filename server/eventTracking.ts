import type { Express, Request, RequestHandler, Response } from "express";
import type { Pool, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import {
  isValidTrackingId,
  normalizeTrackingId,
  purchaseDedupId,
  sanitizeAdCookieId,
  stripUrlQuery,
  tokenLast4,
  TRACKING_ID_PATTERNS,
  type AdminEventTrackingLockRequest,
  type CheckoutTrackingContextRequest,
  type PublicEventTracking,
  type ServerTrackingProvider,
  type StaffEventTrackingSettings,
  type StaffEventTrackingTestRequest,
  type StaffEventTrackingTestResponse,
  type StaffEventTrackingUpdateRequest,
  type TrackingIdField,
} from "../shared/eventTracking.js";
import { canOrganizerEditEvents } from "../shared/staffRoles.js";
import { decryptSecret, encryptSecret } from "./mercadoPago.js";
import { assertMemberCanAccessEvent, getOrganizerMemberRole } from "./staffPortal.js";

/**
 * Organizer marketing trackers (Meta Pixel + Conversions API, GA4, TikTok Pixel + Events API,
 * Google Ads). See shared/eventTracking.ts for the privacy rules.
 */

export const META_GRAPH_VERSION = "v21.0";
const META_GRAPH_BASE = "https://graph.facebook.com";
const TIKTOK_EVENTS_URL = "https://business-api.tiktok.com/open_api/v1.3/event/track/";
const SEND_TIMEOUT_MS = 3500;
const MAX_SEND_ATTEMPTS = 3;

type FetchLike = (
  url: string,
  init: { method: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

interface AuthedRequest extends Request {
  auth?: { actor: "organizer" | "admin" | "athlete"; id: number; organizerId?: number };
}

export interface EventTrackingDeps {
  pool: Pool;
  requireOrganizer: RequestHandler;
  requireAdmin: RequestHandler;
  appUrl: string;
  /** Injected for tests. Defaults to global fetch. */
  fetchImpl?: FetchLike;
  /** Override live/dry-run detection (tests). */
  live?: boolean;
}

/**
 * Server events only go to Meta/TikTok from production (or with TRACKING_CAPI_LIVE=1).
 * Local dev + Playwright share the production DB: they must never report real conversions.
 */
export function isTrackingCapiLive(): boolean {
  if (process.env.TRACKING_CAPI_DRY_RUN === "1") return false;
  if (process.env.TRACKING_CAPI_LIVE === "1") return true;
  return process.env.VERCEL_ENV === "production";
}

function fetchWithTimeout(fetchImpl: FetchLike, url: string, init: Parameters<FetchLike>[1]) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), SEND_TIMEOUT_MS);
  return fetchImpl(url, { ...init, signal: ctrl.signal }).finally(() => clearTimeout(timer));
}

function defaultFetch(): FetchLike {
  return (url, init) => fetch(url, init) as unknown as ReturnType<FetchLike>;
}

/** Never echo a token back in an error message we store or return. */
function scrubSecrets(message: string, secrets: Array<string | null | undefined>): string {
  let out = message;
  for (const s of secrets) if (s) out = out.split(s).join("•••");
  return out.slice(0, 500);
}

// ─── Settings read/write ────────────────────────────────────────────────────

type SettingsRow = RowDataPacket & {
  event_id: number;
  is_enabled: number;
  meta_pixel_id: string | null;
  meta_capi_token_enc: string | null;
  meta_capi_token_last4: string | null;
  ga4_measurement_id: string | null;
  tiktok_pixel_id: string | null;
  tiktok_access_token_enc: string | null;
  tiktok_access_token_last4: string | null;
  google_ads_conversion_id: string | null;
  google_ads_conversion_label: string | null;
  admin_disabled: number;
  admin_disabled_reason: string | null;
  updated_at: Date | string | null;
};

async function loadSettingsRow(pool: Pool, eventId: number): Promise<SettingsRow | null> {
  const [rows] = await pool.query<SettingsRow[]>(
    `SELECT * FROM event_tracking_settings WHERE event_id = ? LIMIT 1`,
    [eventId],
  );
  return rows[0] ?? null;
}

function toIso(v: Date | string | null | undefined): string | null {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v).replace(" ", "T") + (String(v).includes("Z") ? "" : "Z"));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

async function toStaffSettings(pool: Pool, eventId: number, row: SettingsRow | null): Promise<StaffEventTrackingSettings> {
  const [statRows] = await pool.query<RowDataPacket[]>(
    `SELECT s.status, COUNT(*) AS n
     FROM payment_conversion_sends s JOIN payments p ON p.id = s.payment_id
     WHERE p.event_id = ? AND s.created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
     GROUP BY s.status`,
    [eventId],
  );
  const stat = (k: string) => Number(statRows.find((r) => r.status === k)?.n ?? 0);
  return {
    eventId,
    isEnabled: row ? Number(row.is_enabled) === 1 : true,
    metaPixelId: row?.meta_pixel_id ?? null,
    metaCapiTokenConfigured: Boolean(row?.meta_capi_token_enc),
    metaCapiTokenLast4: row?.meta_capi_token_enc ? row.meta_capi_token_last4 : null,
    ga4MeasurementId: row?.ga4_measurement_id ?? null,
    tiktokPixelId: row?.tiktok_pixel_id ?? null,
    tiktokAccessTokenConfigured: Boolean(row?.tiktok_access_token_enc),
    tiktokAccessTokenLast4: row?.tiktok_access_token_enc ? row.tiktok_access_token_last4 : null,
    googleAdsConversionId: row?.google_ads_conversion_id ?? null,
    googleAdsConversionLabel: row?.google_ads_conversion_label ?? null,
    adminDisabled: row ? Number(row.admin_disabled) === 1 : false,
    adminDisabledReason: row?.admin_disabled_reason ?? null,
    updatedAt: toIso(row?.updated_at),
    serverStats: { sent: stat("sent"), failed: stat("failed"), dryRun: stat("dry_run") },
  };
}

/** Public event page payload: IDs only, null when off / admin-locked / simulation. */
export async function loadPublicEventTracking(
  pool: Pool,
  eventId: number,
  opts: { isSimulation?: boolean } = {},
): Promise<PublicEventTracking | null> {
  if (opts.isSimulation) return null;
  let row: SettingsRow | null;
  try {
    row = await loadSettingsRow(pool, eventId);
  } catch (err) {
    // Trackers are optional: a lookup failure must never break the public event page.
    console.error("[tracking] settings lookup failed", { eventId, error: (err as Error)?.message ?? String(err) });
    return null;
  }
  if (!row || Number(row.is_enabled) !== 1 || Number(row.admin_disabled) === 1) return null;
  const out: PublicEventTracking = {
    metaPixelId: row.meta_pixel_id,
    ga4MeasurementId: row.ga4_measurement_id,
    tiktokPixelId: row.tiktok_pixel_id,
    googleAdsConversionId: row.google_ads_conversion_id,
    googleAdsConversionLabel: row.google_ads_conversion_id ? row.google_ads_conversion_label : null,
  };
  // Re-validate on the way out: a bad row (manual DB edit) never reaches the page as code.
  if (!isValidTrackingId("metaPixelId", out.metaPixelId)) out.metaPixelId = null;
  if (!isValidTrackingId("ga4MeasurementId", out.ga4MeasurementId)) out.ga4MeasurementId = null;
  if (!isValidTrackingId("tiktokPixelId", out.tiktokPixelId)) out.tiktokPixelId = null;
  if (!isValidTrackingId("googleAdsConversionId", out.googleAdsConversionId)) {
    out.googleAdsConversionId = null;
    out.googleAdsConversionLabel = null;
  }
  if (!isValidTrackingId("googleAdsConversionLabel", out.googleAdsConversionLabel)) out.googleAdsConversionLabel = null;
  return out.metaPixelId || out.ga4MeasurementId || out.tiktokPixelId || out.googleAdsConversionId ? out : null;
}

type ValidationError = { code: "invalid_tracking_id"; field: string; error: string };

const ID_FIELDS: Array<{ body: keyof StaffEventTrackingUpdateRequest; field: TrackingIdField; column: string }> = [
  { body: "metaPixelId", field: "metaPixelId", column: "meta_pixel_id" },
  { body: "ga4MeasurementId", field: "ga4MeasurementId", column: "ga4_measurement_id" },
  { body: "tiktokPixelId", field: "tiktokPixelId", column: "tiktok_pixel_id" },
  { body: "googleAdsConversionId", field: "googleAdsConversionId", column: "google_ads_conversion_id" },
  { body: "googleAdsConversionLabel", field: "googleAdsConversionLabel", column: "google_ads_conversion_label" },
];

const TOKEN_FIELDS: Array<{ body: "metaCapiToken" | "tiktokAccessToken"; column: string; last4: string }> = [
  { body: "metaCapiToken", column: "meta_capi_token_enc", last4: "meta_capi_token_last4" },
  { body: "tiktokAccessToken", column: "tiktok_access_token_enc", last4: "tiktok_access_token_last4" },
];

/** Builds the column→value patch for an update body, or a validation error. */
export function buildTrackingPatch(
  body: StaffEventTrackingUpdateRequest,
): { ok: true; patch: Record<string, string | number | null> } | { ok: false; err: ValidationError } {
  const patch: Record<string, string | number | null> = {};
  if (body.isEnabled !== undefined) {
    if (typeof body.isEnabled !== "boolean") {
      return { ok: false, err: { code: "invalid_tracking_id", field: "isEnabled", error: "isEnabled must be boolean" } };
    }
    patch.is_enabled = body.isEnabled ? 1 : 0;
  }
  for (const f of ID_FIELDS) {
    if (!(f.body in body)) continue;
    const raw = body[f.body];
    if (raw !== null && raw !== undefined && typeof raw !== "string") {
      return { ok: false, err: { code: "invalid_tracking_id", field: f.body, error: `${f.body} is invalid` } };
    }
    const v = normalizeTrackingId(f.field, raw);
    if (!isValidTrackingId(f.field, v)) {
      return { ok: false, err: { code: "invalid_tracking_id", field: f.body, error: `${f.body} is invalid` } };
    }
    patch[f.column] = v;
  }
  for (const t of TOKEN_FIELDS) {
    if (!(t.body in body) || body[t.body] === undefined) continue;
    const raw = body[t.body];
    if (raw === null || (typeof raw === "string" && raw.trim() === "")) {
      patch[t.column] = null;
      patch[t.last4] = null;
      continue;
    }
    const v = typeof raw === "string" ? raw.trim() : "";
    if (!TRACKING_ID_PATTERNS.serverToken.test(v)) {
      return { ok: false, err: { code: "invalid_tracking_id", field: t.body, error: `${t.body} is invalid` } };
    }
    patch[t.column] = encryptSecret(v);
    patch[t.last4] = tokenLast4(v);
  }
  return { ok: true, patch };
}

// ─── Server-side conversions ────────────────────────────────────────────────

type ConversionPayment = {
  paymentId: number;
  publicUuid: string;
  eventId: number;
  eventPublicUuid: string;
  eventSlug: string;
  amountCents: number;
  currency: string;
  paidAtSec: number;
};

type ConversionContext = {
  fbp: string | null;
  fbc: string | null;
  ttp: string | null;
  ttclid: string | null;
  userAgent: string | null;
  pageUrl: string | null;
};

export function buildMetaPurchasePayload(p: ConversionPayment, ctx: ConversionContext, appUrl: string) {
  const user_data: Record<string, string> = {};
  if (ctx.fbp) user_data.fbp = ctx.fbp;
  if (ctx.fbc) user_data.fbc = ctx.fbc;
  if (ctx.userAgent) user_data.client_user_agent = ctx.userAgent;
  return {
    data: [
      {
        event_name: "Purchase",
        event_time: p.paidAtSec,
        event_id: purchaseDedupId(p.publicUuid),
        action_source: "website",
        event_source_url: ctx.pageUrl ?? `${appUrl.replace(/\/$/, "")}/events/${p.eventSlug}`,
        user_data,
        custom_data: {
          currency: p.currency,
          value: Math.round(p.amountCents) / 100,
          content_ids: [p.eventPublicUuid],
          content_type: "product",
          order_id: p.publicUuid,
        },
      },
    ],
  };
}

export function buildTiktokPurchasePayload(p: ConversionPayment, ctx: ConversionContext, pixelId: string, appUrl: string) {
  const user: Record<string, string> = {};
  if (ctx.ttp) user.ttp = ctx.ttp;
  if (ctx.ttclid) user.ttclid = ctx.ttclid;
  if (ctx.userAgent) user.user_agent = ctx.userAgent;
  return {
    event_source: "web",
    event_source_id: pixelId,
    data: [
      {
        event: "CompletePayment",
        event_time: p.paidAtSec,
        event_id: purchaseDedupId(p.publicUuid),
        user,
        page: { url: ctx.pageUrl ?? `${appUrl.replace(/\/$/, "")}/events/${p.eventSlug}` },
        properties: {
          currency: p.currency,
          value: Math.round(p.amountCents) / 100,
          content_type: "product",
          contents: [{ content_id: p.eventPublicUuid, quantity: 1 }],
          order_id: p.publicUuid,
        },
      },
    ],
  };
}

async function claimSend(pool: Pool, paymentId: number, provider: ServerTrackingProvider): Promise<boolean> {
  const [ins] = await pool.query<ResultSetHeader>(
    `INSERT IGNORE INTO payment_conversion_sends (payment_id, provider, status, attempts) VALUES (?, ?, 'sending', 1)`,
    [paymentId, provider],
  );
  if (ins.affectedRows === 1) return true;
  // Retry a failed send (or one stuck "sending" > 5 min after a crashed instance).
  const [upd] = await pool.query<ResultSetHeader>(
    `UPDATE payment_conversion_sends SET status = 'sending', attempts = attempts + 1, error_message = NULL
     WHERE payment_id = ? AND provider = ? AND attempts < ?
       AND (status = 'failed' OR (status = 'sending' AND updated_at < DATE_SUB(NOW(), INTERVAL 5 MINUTE)))`,
    [paymentId, provider, MAX_SEND_ATTEMPTS],
  );
  return upd.affectedRows === 1;
}

async function finishSend(
  pool: Pool,
  paymentId: number,
  provider: ServerTrackingProvider,
  status: "sent" | "failed" | "dry_run",
  dedupId: string,
  error: string | null,
) {
  await pool.query(
    `UPDATE payment_conversion_sends SET status = ?, event_id_sent = ?, error_message = ?,
       sent_at = IF(? IN ('sent','dry_run'), NOW(), sent_at)
     WHERE payment_id = ? AND provider = ?`,
    [status, dedupId, error, status, paymentId, provider],
  );
}

export type ConversionDispatchResult = Partial<Record<ServerTrackingProvider, "sent" | "failed" | "dry_run" | "skipped">>;

/**
 * Sends the server-side Purchase for a succeeded payment to the event's Meta / TikTok accounts.
 * Idempotent (one row per payment + provider), bounded (3.5 s per call), and never throws:
 * a tracker outage must never affect registration or webhooks.
 */
export async function dispatchPaymentConversions(
  deps: Pick<EventTrackingDeps, "pool" | "appUrl" | "fetchImpl" | "live">,
  paymentPublicUuid: string,
): Promise<ConversionDispatchResult> {
  const out: ConversionDispatchResult = {};
  try {
    const { pool } = deps;
    const [payRows] = await pool.query<RowDataPacket[]>(
      `SELECT p.id, p.public_uuid, p.event_id, p.amount_cents, p.currency, p.status, p.is_simulation,
              UNIX_TIMESTAMP(COALESCE(p.paid_at, p.updated_at)) AS paid_ts,
              e.public_uuid AS event_public_uuid, e.slug AS event_slug
       FROM payments p JOIN events e ON e.id = p.event_id
       WHERE p.public_uuid = ? LIMIT 1`,
      [paymentPublicUuid],
    );
    const pay = payRows[0];
    if (!pay || pay.status !== "succeeded" || Number(pay.is_simulation) === 1 || Number(pay.amount_cents) <= 0) {
      return out;
    }
    const settings = await loadSettingsRow(pool, Number(pay.event_id));
    if (!settings || Number(settings.is_enabled) !== 1 || Number(settings.admin_disabled) === 1) return out;

    const [ctxRows] = await pool.query<RowDataPacket[]>(
      `SELECT fbp, fbc, ttp, ttclid, user_agent, page_url FROM payment_tracking_contexts WHERE payment_id = ? LIMIT 1`,
      [pay.id],
    );
    const c = ctxRows[0];
    const ctx: ConversionContext = {
      fbp: c?.fbp ?? null,
      fbc: c?.fbc ?? null,
      ttp: c?.ttp ?? null,
      ttclid: c?.ttclid ?? null,
      userAgent: c?.user_agent ?? null,
      pageUrl: c?.page_url ?? null,
    };
    const payment: ConversionPayment = {
      paymentId: Number(pay.id),
      publicUuid: String(pay.public_uuid),
      eventId: Number(pay.event_id),
      eventPublicUuid: String(pay.event_public_uuid),
      eventSlug: String(pay.event_slug),
      amountCents: Number(pay.amount_cents),
      currency: String(pay.currency || "MXN").toUpperCase(),
      paidAtSec: Number(pay.paid_ts) || Math.floor(Date.now() / 1000),
    };
    const live = deps.live ?? isTrackingCapiLive();
    const fetchImpl = deps.fetchImpl ?? defaultFetch();
    const dedupId = purchaseDedupId(payment.publicUuid);

    const metaToken = decryptSecret(settings.meta_capi_token_enc);
    if (settings.meta_pixel_id && metaToken) {
      // Meta needs at least one browser identifier; without a checkout context there is nothing to match.
      if (!ctx.fbp && !ctx.fbc && !ctx.userAgent) out.meta = "skipped";
      else if (await claimSend(pool, payment.paymentId, "meta")) {
        if (!live) {
          await finishSend(pool, payment.paymentId, "meta", "dry_run", dedupId, null);
          out.meta = "dry_run";
        } else {
          try {
            const res = await fetchWithTimeout(
              fetchImpl,
              `${META_GRAPH_BASE}/${META_GRAPH_VERSION}/${encodeURIComponent(settings.meta_pixel_id)}/events?access_token=${encodeURIComponent(metaToken)}`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(buildMetaPurchasePayload(payment, ctx, deps.appUrl)),
              },
            );
            if (res.ok) {
              await finishSend(pool, payment.paymentId, "meta", "sent", dedupId, null);
              out.meta = "sent";
            } else {
              const txt = scrubSecrets(`HTTP ${res.status}: ${(await res.text()).slice(0, 400)}`, [metaToken]);
              await finishSend(pool, payment.paymentId, "meta", "failed", dedupId, txt);
              out.meta = "failed";
            }
          } catch (err) {
            await finishSend(pool, payment.paymentId, "meta", "failed", dedupId, scrubSecrets(String((err as Error)?.message ?? err), [metaToken]));
            out.meta = "failed";
          }
        }
      }
    }

    const ttToken = decryptSecret(settings.tiktok_access_token_enc);
    if (settings.tiktok_pixel_id && ttToken) {
      if (!ctx.ttp && !ctx.ttclid && !ctx.userAgent) out.tiktok = "skipped";
      else if (await claimSend(pool, payment.paymentId, "tiktok")) {
        if (!live) {
          await finishSend(pool, payment.paymentId, "tiktok", "dry_run", dedupId, null);
          out.tiktok = "dry_run";
        } else {
          try {
            const res = await fetchWithTimeout(fetchImpl, TIKTOK_EVENTS_URL, {
              method: "POST",
              headers: { "Content-Type": "application/json", "Access-Token": ttToken },
              body: JSON.stringify(buildTiktokPurchasePayload(payment, ctx, settings.tiktok_pixel_id, deps.appUrl)),
            });
            const txt = await res.text();
            let apiCode = 0;
            try {
              apiCode = Number((JSON.parse(txt) as { code?: number }).code ?? 0);
            } catch {
              apiCode = res.ok ? 0 : -1;
            }
            if (res.ok && apiCode === 0) {
              await finishSend(pool, payment.paymentId, "tiktok", "sent", dedupId, null);
              out.tiktok = "sent";
            } else {
              await finishSend(pool, payment.paymentId, "tiktok", "failed", dedupId, scrubSecrets(`HTTP ${res.status}: ${txt.slice(0, 400)}`, [ttToken]));
              out.tiktok = "failed";
            }
          } catch (err) {
            await finishSend(pool, payment.paymentId, "tiktok", "failed", dedupId, scrubSecrets(String((err as Error)?.message ?? err), [ttToken]));
            out.tiktok = "failed";
          }
        }
      }
    }
  } catch (err) {
    console.error("[tracking] conversion dispatch failed", {
      paymentPublicUuid,
      error: (err as Error)?.message ?? String(err),
    });
  }
  return out;
}

// ─── Routes ─────────────────────────────────────────────────────────────────

type EventRow = { id: number; organizerId: number; slug: string; publicUuid: string };

async function loadEvent(pool: Pool, eventId: number): Promise<EventRow | null> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT id, organizer_id, slug, public_uuid FROM events WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
    [eventId],
  );
  const r = rows[0];
  return r ? { id: Number(r.id), organizerId: Number(r.organizer_id), slug: String(r.slug), publicUuid: String(r.public_uuid) } : null;
}

function registerStaffRoutes(app: Express, deps: EventTrackingDeps, basePath: "organizer" | "admin", requireAuth: RequestHandler) {
  const prefix = `/api/${basePath}/events/:eventId/tracking`;

  async function authorize(req: AuthedRequest, res: Response): Promise<EventRow | null> {
    const eventId = Number(req.params.eventId);
    if (!Number.isInteger(eventId) || eventId <= 0) {
      res.status(400).json({ error: "Invalid event id" });
      return null;
    }
    const ev = await loadEvent(deps.pool, eventId);
    if (!ev) {
      res.status(404).json({ error: "Event not found" });
      return null;
    }
    if (basePath === "organizer") {
      const organizerId = req.auth?.organizerId;
      if (!organizerId || organizerId !== ev.organizerId) {
        res.status(404).json({ error: "Event not found" });
        return null;
      }
      const role = await getOrganizerMemberRole(deps.pool, req.auth!.id, organizerId);
      if (!role || !canOrganizerEditEvents(role)) {
        res.status(403).json({ error: "Insufficient permissions" });
        return null;
      }
      if (!(await assertMemberCanAccessEvent(deps.pool, req.auth!.id, organizerId, eventId))) {
        res.status(404).json({ error: "Event not found" });
        return null;
      }
    }
    return ev;
  }

  app.get(prefix, requireAuth, async (req: AuthedRequest, res) => {
    const ev = await authorize(req, res);
    if (!ev) return;
    res.json(await toStaffSettings(deps.pool, ev.id, await loadSettingsRow(deps.pool, ev.id)));
  });

  app.put(prefix, requireAuth, async (req: AuthedRequest, res) => {
    const ev = await authorize(req, res);
    if (!ev) return;
    const body = (req.body ?? {}) as StaffEventTrackingUpdateRequest;
    const built = buildTrackingPatch(body);
    if (built.ok === false) return res.status(400).json(built.err);
    const patch = { ...built.patch, updated_by_staff_id: req.auth?.id ?? null };
    const cols = Object.keys(patch);
    const vals = cols.map((c) => patch[c]);
    await deps.pool.query(
      `INSERT INTO event_tracking_settings (event_id, ${cols.join(", ")}) VALUES (?, ${cols.map(() => "?").join(", ")})
       ON DUPLICATE KEY UPDATE ${cols.map((c) => `${c} = VALUES(${c})`).join(", ")}`,
      [ev.id, ...vals],
    );
    // Google Ads label without an ID is meaningless: clear it.
    await deps.pool.query(
      `UPDATE event_tracking_settings SET google_ads_conversion_label = NULL
       WHERE event_id = ? AND google_ads_conversion_id IS NULL AND google_ads_conversion_label IS NOT NULL`,
      [ev.id],
    );
    res.json(await toStaffSettings(deps.pool, ev.id, await loadSettingsRow(deps.pool, ev.id)));
  });

  app.post(`${prefix}/test`, requireAuth, async (req: AuthedRequest, res) => {
    const ev = await authorize(req, res);
    if (!ev) return;
    const body = (req.body ?? {}) as StaffEventTrackingTestRequest;
    const provider = body.provider;
    if (provider !== "meta" && provider !== "tiktok") {
      return res.status(400).json({ code: "invalid_tracking_provider", error: "provider must be meta or tiktok" });
    }
    const testCode = typeof body.testEventCode === "string" ? body.testEventCode.trim() : "";
    if (testCode && !TRACKING_ID_PATTERNS.testEventCode.test(testCode)) {
      return res.status(400).json({ code: "invalid_tracking_id", field: "testEventCode", error: "testEventCode is invalid" });
    }
    const row = await loadSettingsRow(deps.pool, ev.id);
    const pixel = provider === "meta" ? row?.meta_pixel_id : row?.tiktok_pixel_id;
    const token = decryptSecret(provider === "meta" ? row?.meta_capi_token_enc : row?.tiktok_access_token_enc);
    if (!pixel || !token) {
      return res.status(400).json({ code: "tracking_not_configured", error: "Pixel ID and server token are required" });
    }
    if (provider === "tiktok" && !testCode) {
      return res.status(400).json({ code: "tracking_test_code_required", error: "TikTok needs a test event code" });
    }
    const live = deps.live ?? isTrackingCapiLive();
    const result = (r: StaffEventTrackingTestResponse) => res.json(r);
    if (!live) return result({ ok: true, provider, result: "dry_run" });

    const fetchImpl = deps.fetchImpl ?? defaultFetch();
    const appUrl = deps.appUrl.replace(/\/$/, "");
    try {
      if (provider === "meta") {
        if (!testCode) {
          const r = await fetchWithTimeout(
            fetchImpl,
            `${META_GRAPH_BASE}/${META_GRAPH_VERSION}/${encodeURIComponent(pixel)}?fields=id&access_token=${encodeURIComponent(token)}`,
            { method: "GET" },
          );
          return r.ok
            ? result({ ok: true, provider, result: "verified" })
            : result({ ok: false, provider, result: "failed", message: scrubSecrets(`HTTP ${r.status}: ${(await r.text()).slice(0, 300)}`, [token]) });
        }
        const r = await fetchWithTimeout(
          fetchImpl,
          `${META_GRAPH_BASE}/${META_GRAPH_VERSION}/${encodeURIComponent(pixel)}/events?access_token=${encodeURIComponent(token)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              test_event_code: testCode,
              data: [
                {
                  event_name: "PageView",
                  event_time: Math.floor(Date.now() / 1000),
                  event_id: `test.${ev.publicUuid}.${Date.now()}`,
                  action_source: "website",
                  event_source_url: `${appUrl}/events/${ev.slug}`,
                  user_data: { client_user_agent: "Triboo-Connection-Test" },
                },
              ],
            }),
          },
        );
        return r.ok
          ? result({ ok: true, provider, result: "test_event_sent" })
          : result({ ok: false, provider, result: "failed", message: scrubSecrets(`HTTP ${r.status}: ${(await r.text()).slice(0, 300)}`, [token]) });
      }
      const r = await fetchWithTimeout(fetchImpl, TIKTOK_EVENTS_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Access-Token": token },
        body: JSON.stringify({
          event_source: "web",
          event_source_id: pixel,
          test_event_code: testCode,
          data: [
            {
              event: "ViewContent",
              event_time: Math.floor(Date.now() / 1000),
              event_id: `test.${ev.publicUuid}.${Date.now()}`,
              user: { user_agent: "Triboo-Connection-Test" },
              page: { url: `${appUrl}/events/${ev.slug}` },
            },
          ],
        }),
      });
      const txt = await r.text();
      let code = -1;
      try {
        code = Number((JSON.parse(txt) as { code?: number }).code ?? -1);
      } catch {
        /* non-JSON */
      }
      return r.ok && code === 0
        ? result({ ok: true, provider, result: "test_event_sent" })
        : result({ ok: false, provider, result: "failed", message: scrubSecrets(`HTTP ${r.status}: ${txt.slice(0, 300)}`, [token]) });
    } catch (err) {
      return result({ ok: false, provider, result: "failed", message: scrubSecrets(String((err as Error)?.message ?? err), [token]) });
    }
  });
}

export function registerEventTrackingRoutes(app: Express, deps: EventTrackingDeps): void {
  registerStaffRoutes(app, deps, "organizer", deps.requireOrganizer);
  registerStaffRoutes(app, deps, "admin", deps.requireAdmin);

  // Admin kill switch: hides every tracker of the event (page + server) until lifted.
  app.put("/api/admin/events/:eventId/tracking/lock", deps.requireAdmin, async (req: AuthedRequest, res) => {
    const eventId = Number(req.params.eventId);
    const ev = Number.isInteger(eventId) && eventId > 0 ? await loadEvent(deps.pool, eventId) : null;
    if (!ev) return res.status(404).json({ error: "Event not found" });
    const body = (req.body ?? {}) as AdminEventTrackingLockRequest;
    if (typeof body.disabled !== "boolean") return res.status(400).json({ error: "disabled must be boolean" });
    const reason = body.disabled && typeof body.reason === "string" ? body.reason.trim().slice(0, 255) || null : null;
    await deps.pool.query(
      `INSERT INTO event_tracking_settings (event_id, admin_disabled, admin_disabled_reason, updated_by_staff_id)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE admin_disabled = VALUES(admin_disabled),
         admin_disabled_reason = VALUES(admin_disabled_reason), updated_by_staff_id = VALUES(updated_by_staff_id)`,
      [ev.id, body.disabled ? 1 : 0, reason, req.auth?.id ?? null],
    );
    res.json(await toStaffSettings(deps.pool, ev.id, await loadSettingsRow(deps.pool, ev.id)));
  });

  // Browser → server: ad cookie ids for the checkout's later server-side Purchase.
  app.post("/api/events/:slug/tracking/context", async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as CheckoutTrackingContextRequest;
    const uuid = typeof body.paymentPublicUuid === "string" ? body.paymentPublicUuid.trim() : "";
    if (!/^[0-9a-f-]{36}$/i.test(uuid)) return res.status(400).json({ error: "Invalid payment" });
    const [rows] = await deps.pool.query<RowDataPacket[]>(
      `SELECT p.id, p.event_id, p.status FROM payments p JOIN events e ON e.id = p.event_id
       WHERE p.public_uuid = ? AND e.slug = ? AND e.deleted_at IS NULL LIMIT 1`,
      [uuid, String(req.params.slug)],
    );
    const pay = rows[0];
    // Same 204 for "unknown" and "not tracked": nothing to learn by probing ids.
    if (!pay || !["pending", "processing", "succeeded"].includes(String(pay.status))) return res.status(204).end();
    const settings = await loadSettingsRow(deps.pool, Number(pay.event_id));
    const serverOn =
      settings &&
      Number(settings.is_enabled) === 1 &&
      Number(settings.admin_disabled) !== 1 &&
      ((settings.meta_pixel_id && settings.meta_capi_token_enc) || (settings.tiktok_pixel_id && settings.tiktok_access_token_enc));
    if (!serverOn) return res.status(204).end();
    const ua = typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"].slice(0, 512) : null;
    await deps.pool.query(
      `INSERT INTO payment_tracking_contexts (payment_id, event_id, fbp, fbc, ttp, ttclid, user_agent, page_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE fbp = COALESCE(VALUES(fbp), fbp), fbc = COALESCE(VALUES(fbc), fbc),
         ttp = COALESCE(VALUES(ttp), ttp), ttclid = COALESCE(VALUES(ttclid), ttclid),
         user_agent = COALESCE(VALUES(user_agent), user_agent), page_url = COALESCE(VALUES(page_url), page_url)`,
      [
        pay.id,
        pay.event_id,
        sanitizeAdCookieId(body.fbp),
        sanitizeAdCookieId(body.fbc),
        sanitizeAdCookieId(body.ttp),
        sanitizeAdCookieId(body.ttclid),
        ua,
        stripUrlQuery(body.pageUrl),
      ],
    );
    res.status(204).end();
  });
}
