import { createHmac, timingSafeEqual } from "node:crypto";
import type { Express, Request, RequestHandler, Response } from "express";
import type { Pool, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import type {
  CreateEventBroadcastRequest,
  EventBroadcastAudienceResponse,
  EventBroadcastListResponse,
  EventBroadcastPreviewRequest,
  EventBroadcastPreviewResponse,
  EventBroadcastRow,
  EventBroadcastSendResponse,
  EventBroadcastTemplatesResponse,
} from "../shared/api.js";
import {
  buildOrganizerBroadcastFrom,
  buildEventBroadcastEmail,
} from "../shared/eventBroadcastEmail.js";
import {
  buildEventBroadcastTemplate,
  EVENT_BROADCAST_TEMPLATE_KEYS,
} from "../shared/eventBroadcasts.js";
import {
  BROADCAST_BATCH_SIZE,
  dedupeBroadcastAudience,
  formatEventDateLabel,
  personalizeBroadcastHtml,
} from "../shared/eventBroadcastSend.js";
import { canOrganizerEditEvents } from "../shared/staffRoles.js";
import {
  assertMemberCanAccessEvent,
  getOrganizerMemberRole,
} from "./staffPortal.js";
import { MANAGED_PARTICIPANT_EMAIL_DOMAIN } from "../shared/participantIdentity.js";

const MANAGED_EMAIL_LIKE = `%@${MANAGED_PARTICIPANT_EMAIL_DOMAIN}`;

/**
 * Event notices ("Comunicación"): an organizer writes one message to every confirmed
 * registrant of ONE event. Sent with Resend batch sends (works with a send-only key):
 *   create → snapshot recipients (deduped, unsubscribes removed) → send in chunks of 100
 *   with a per-chunk idempotency key → resumable (client "continue" calls + cron).
 * Scheduled notices are sent by the 5-minute cron with the audience as of SEND time.
 */

type ActorType = "organizer" | "admin";

interface AuthedRequest extends Request {
  auth?: {
    actor: ActorType | "athlete";
    id: number;
    organizerId?: number;
  };
}

export interface BroadcastBatchEmail {
  to: string;
  from: string;
  replyTo?: string;
  subject: string;
  html: string;
  headers?: Record<string, string>;
}

export type BroadcastBatchSender = (
  emails: BroadcastBatchEmail[],
  opts: { idempotencyKey: string },
) => Promise<{ ok: boolean; error?: string }>;

export interface EventBroadcastDeps {
  pool: Pool;
  requireOrganizer: RequestHandler;
  requireAdmin: RequestHandler;
  /** Sends ≤100 emails in ONE provider call (all-or-nothing). */
  sendBatch: BroadcastBatchSender;
  /** Bare address or "Name <address>"; the organizer name is shown in front of it. */
  fromEmail: string;
  appUrl: string;
  /** HMAC secret for unsubscribe links. */
  unsubscribeSecret: string;
  newPublicUuid: () => string;
  normalizeLocale: (value?: string | null) => "es" | "en";
  /** Pause between provider calls (rate limit ~2 req/s). Tests pass 0. */
  batchPauseMs?: number;
}

type EventContext = {
  eventId: number;
  organizerId: number;
  organizerName: string;
  organizerEmail: string | null;
  eventTitle: string;
  eventStartDate: Date;
  eventTimeZone: string;
  eventLocation: string | null;
  locale: "es" | "en";
};

const SEND_BUDGET_MS = 20_000;
const LOCK_SECONDS = 45;
const MAX_SEND_ATTEMPTS = 6;

function parseEventId(raw: string): number | null {
  const id = Number(raw);
  return Number.isFinite(id) && id > 0 ? id : null;
}

function routeEventId(raw: string | string[] | undefined): number | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return parseEventId(value ?? "");
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function mapBroadcastRow(row: RowDataPacket): EventBroadcastRow {
  return {
    id: Number(row.id),
    publicUuid: String(row.public_uuid),
    eventId: Number(row.event_id),
    organizerId: Number(row.organizer_id),
    audienceType: "confirmed",
    templateKey: row.template_key ? String(row.template_key) : null,
    subject: String(row.subject),
    contentHtml: String(row.content_html),
    fromDisplay: String(row.from_display),
    replyTo: row.reply_to ? String(row.reply_to) : null,
    status: row.status,
    sendMode: row.send_mode,
    scheduledAt: row.scheduled_at ? new Date(row.scheduled_at).toISOString() : null,
    sentAt: row.sent_at ? new Date(row.sent_at).toISOString() : null,
    recipientCount: Number(row.recipient_count ?? 0),
    sentCount: Number(row.sent_count ?? 0),
    failedCount: Number(row.failed_count ?? 0),
    skippedUnsubscribed: Number(row.skipped_unsubscribed ?? 0),
    errorMessage: row.error_message ? String(row.error_message) : null,
    createdAt: new Date(row.created_at).toISOString(),
    createdByMemberId: row.created_by_member_id ? Number(row.created_by_member_id) : null,
    createdByAdminId: row.created_by_admin_id ? Number(row.created_by_admin_id) : null,
  };
}

async function loadEventContext(
  pool: Pool,
  eventId: number,
  locale: "es" | "en",
): Promise<EventContext | null> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT e.id, e.organizer_id, e.title, e.start_date, e.timezone, e.location_name, e.location_city,
            o.name AS organizer_name, o.email AS organizer_email
     FROM events e
     JOIN organizers o ON o.id = e.organizer_id AND o.deleted_at IS NULL
     WHERE e.id = ? AND e.deleted_at IS NULL
     LIMIT 1`,
    [eventId],
  );
  const row = rows[0];
  if (!row) return null;
  const locationParts = [row.location_name, row.location_city].filter(Boolean);
  const organizerEmail = String(row.organizer_email ?? "").trim();
  return {
    eventId,
    organizerId: Number(row.organizer_id),
    organizerName: String(row.organizer_name),
    organizerEmail: organizerEmail.includes("@") ? organizerEmail : null,
    eventTitle: String(row.title),
    eventStartDate: new Date(row.start_date),
    eventTimeZone: String(row.timezone || "America/Mexico_City"),
    eventLocation: locationParts.length ? locationParts.join(", ") : null,
    locale,
  };
}

// ── Unsubscribe links (per organizer) ────────────────────────────────────────

function b64url(input: string | Buffer): string {
  return Buffer.from(input).toString("base64url");
}

export function signBroadcastUnsubscribeToken(
  secret: string,
  payload: { organizerId: number; email: string; eventId: number },
): string {
  const body = b64url(JSON.stringify({ o: payload.organizerId, e: payload.email.toLowerCase(), v: payload.eventId }));
  const sig = createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifyBroadcastUnsubscribeToken(
  secret: string,
  token: string,
): { organizerId: number; email: string; eventId: number } | null {
  const [body, sig] = String(token || "").split(".");
  if (!body || !sig) return null;
  const expected = createHmac("sha256", secret).update(body).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { o: number; e: string; v: number };
    if (!parsed.o || !parsed.e) return null;
    return { organizerId: Number(parsed.o), email: String(parsed.e), eventId: Number(parsed.v) || 0 };
  } catch {
    return null;
  }
}

function unsubscribeUrl(deps: EventBroadcastDeps, organizerId: number, email: string, eventId: number): string {
  const token = signBroadcastUnsubscribeToken(deps.unsubscribeSecret, { organizerId, email, eventId });
  return `${deps.appUrl.replace(/\/$/, "")}/api/public/event-notices/unsubscribe?t=${encodeURIComponent(token)}`;
}

// ── Audience ─────────────────────────────────────────────────────────────────

async function loadAudience(pool: Pool, eventId: number, organizerId: number) {
  const [rows] = await pool.query<RowDataPacket[]>(
    // Runners managed by the buyer have an internal address (no inbox): the buyer gets the notice
    // (once — the audience is deduped by email).
    `SELECT CASE WHEN a.email LIKE ? THEN pa.email ELSE a.email END AS email,
            CASE WHEN a.email LIKE ? THEN pa.first_name ELSE a.first_name END AS first_name
     FROM registrations r
     JOIN athletes a ON a.id = r.athlete_id AND a.deleted_at IS NULL
     LEFT JOIN athletes pa ON pa.id = r.purchaser_athlete_id AND pa.deleted_at IS NULL
     WHERE r.event_id = ? AND r.status = 'confirmed' AND r.deleted_at IS NULL
       AND a.email IS NOT NULL AND TRIM(a.email) <> ''
     ORDER BY r.id ASC`,
    [MANAGED_EMAIL_LIKE, MANAGED_EMAIL_LIKE, eventId],
  );
  const [unsubs] = await pool.query<RowDataPacket[]>(
    `SELECT email FROM event_broadcast_unsubscribes WHERE organizer_id = ?`,
    [organizerId],
  );
  return dedupeBroadcastAudience(
    rows.map((r) => ({ email: r.email ? String(r.email) : null, first_name: r.first_name ? String(r.first_name) : null })),
    unsubs.map((u) => String(u.email)),
  );
}

/** Freezes who receives this notice (once). Safe to call again: existing rows are kept. */
async function snapshotRecipients(pool: Pool, broadcastId: number, eventId: number, organizerId: number) {
  const { recipients, skippedUnsubscribed } = await loadAudience(pool, eventId, organizerId);
  for (let i = 0; i < recipients.length; i += 500) {
    const chunk = recipients.slice(i, i + 500);
    await pool.query(
      `INSERT IGNORE INTO event_broadcast_recipients (broadcast_id, email, first_name)
       VALUES ${chunk.map(() => "(?, ?, ?)").join(", ")}`,
      chunk.flatMap((r) => [broadcastId, r.email, r.firstName]),
    );
  }
  await pool.query(
    `UPDATE event_broadcasts SET recipient_count = ?, skipped_unsubscribed = ? WHERE id = ?`,
    [recipients.length, skippedUnsubscribed, broadcastId],
  );
  return recipients.length;
}

// ── Sending ──────────────────────────────────────────────────────────────────

async function acquireLock(pool: Pool, broadcastId: number): Promise<boolean> {
  const [res] = await pool.query<ResultSetHeader>(
    `UPDATE event_broadcasts
     SET lock_until = DATE_ADD(UTC_TIMESTAMP(), INTERVAL ${LOCK_SECONDS} SECOND)
     WHERE id = ? AND (lock_until IS NULL OR lock_until < UTC_TIMESTAMP())`,
    [broadcastId],
  );
  return res.affectedRows === 1;
}

async function releaseLock(pool: Pool, broadcastId: number) {
  await pool.query(`UPDATE event_broadcasts SET lock_until = NULL WHERE id = ?`, [broadcastId]);
}

async function refreshCounts(pool: Pool, broadcastId: number) {
  const [[c]] = await pool.query<RowDataPacket[]>(
    `SELECT SUM(status = 'sent') AS sent, SUM(status = 'failed') AS failed, SUM(status = 'pending') AS pending
     FROM event_broadcast_recipients WHERE broadcast_id = ?`,
    [broadcastId],
  );
  const sent = Number(c?.sent ?? 0);
  const failed = Number(c?.failed ?? 0);
  const pending = Number(c?.pending ?? 0);
  await pool.query(`UPDATE event_broadcasts SET sent_count = ?, failed_count = ? WHERE id = ?`, [sent, failed, broadcastId]);
  return { sent, failed, pending };
}

/**
 * Sends pending recipients of one broadcast in chunks until done or out of time.
 * Exactly-once per chunk: Resend idempotency key `<uuid>-r<first recipient id>` (24 h).
 */
export async function processBroadcast(
  deps: EventBroadcastDeps,
  broadcastId: number,
  budgetMs = SEND_BUDGET_MS,
): Promise<{ status: EventBroadcastRow["status"]; pending: number }> {
  const { pool } = deps;
  if (!(await acquireLock(pool, broadcastId))) {
    const [[row]] = await pool.query<RowDataPacket[]>(`SELECT status FROM event_broadcasts WHERE id = ?`, [broadcastId]);
    const counts = await refreshCounts(pool, broadcastId);
    return { status: row?.status ?? "sending", pending: counts.pending };
  }
  const started = Date.now();
  try {
    const [[b]] = await pool.query<RowDataPacket[]>(`SELECT * FROM event_broadcasts WHERE id = ? LIMIT 1`, [broadcastId]);
    if (!b || !["sending", "scheduled"].includes(String(b.status))) {
      return { status: b?.status ?? "failed", pending: 0 };
    }
    if (b.status === "scheduled") {
      // Due now: audience as of SEND time (late registrants in, cancellations out).
      await snapshotRecipients(pool, broadcastId, Number(b.event_id), Number(b.organizer_id));
      await pool.query(`UPDATE event_broadcasts SET status = 'sending' WHERE id = ?`, [broadcastId]);
    }
    const organizerId = Number(b.organizer_id);
    const replyTo = b.reply_to ? String(b.reply_to) : undefined;

    while (Date.now() - started < budgetMs) {
      const [chunk] = await pool.query<RowDataPacket[]>(
        `SELECT id, email, first_name FROM event_broadcast_recipients
         WHERE broadcast_id = ? AND status = 'pending' ORDER BY id ASC LIMIT ${BROADCAST_BATCH_SIZE}`,
        [broadcastId],
      );
      if (chunk.length === 0) break;
      const emails: BroadcastBatchEmail[] = chunk.map((r) => {
        const unsub = unsubscribeUrl(deps, organizerId, String(r.email), Number(b.event_id));
        return {
          to: String(r.email),
          from: String(b.from_display),
          replyTo,
          subject: String(b.subject),
          html: personalizeBroadcastHtml(String(b.rendered_html), {
            firstName: r.first_name ? String(r.first_name) : null,
            unsubscribeUrl: unsub,
          }),
          headers: {
            "List-Unsubscribe": `<${unsub}>`,
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
          },
        };
      });
      const result = await deps.sendBatch(emails, { idempotencyKey: `${b.public_uuid}-r${chunk[0].id}` });
      const ids = chunk.map((r) => Number(r.id));
      if (result.ok) {
        await pool.query(
          `UPDATE event_broadcast_recipients SET status = 'sent', sent_at = UTC_TIMESTAMP(), error_message = NULL
           WHERE id IN (${ids.map(() => "?").join(",")})`,
          ids,
        );
        await pool.query(`UPDATE event_broadcasts SET send_attempts = 0, error_message = NULL WHERE id = ?`, [broadcastId]);
      } else {
        const message = (result.error ?? "send failed").slice(0, 255);
        const [[att]] = await pool.query<RowDataPacket[]>(
          `SELECT send_attempts FROM event_broadcasts WHERE id = ?`,
          [broadcastId],
        );
        const attempts = Number(att?.send_attempts ?? 0) + 1;
        await pool.query(`UPDATE event_broadcasts SET send_attempts = ?, error_message = ? WHERE id = ?`, [
          attempts,
          message.slice(0, 500),
          broadcastId,
        ]);
        if (attempts >= MAX_SEND_ATTEMPTS) {
          // Give up on THIS chunk only (keeps the rest of the audience moving).
          await pool.query(
            `UPDATE event_broadcast_recipients SET status = 'failed', error_message = ?
             WHERE id IN (${ids.map(() => "?").join(",")})`,
            [message, ...ids],
          );
          await pool.query(`UPDATE event_broadcasts SET send_attempts = 0 WHERE id = ?`, [broadcastId]);
        } else {
          break; // retry later (client continue / cron), same idempotency key
        }
      }
      if (deps.batchPauseMs !== 0) await sleep(deps.batchPauseMs ?? 600);
    }

    const counts = await refreshCounts(pool, broadcastId);
    if (counts.pending === 0) {
      const finalStatus = counts.sent === 0 && counts.failed > 0 ? "failed" : "sent";
      await pool.query(
        `UPDATE event_broadcasts SET status = ?, sent_at = COALESCE(sent_at, UTC_TIMESTAMP()) WHERE id = ?`,
        [finalStatus, broadcastId],
      );
      return { status: finalStatus, pending: 0 };
    }
    return { status: "sending", pending: counts.pending };
  } finally {
    await releaseLock(pool, broadcastId);
  }
}

/** Cron: due scheduled notices + unfinished sends (not touched in the last minute). */
export async function processDueBroadcasts(deps: EventBroadcastDeps, budgetMs = 20_000) {
  const started = Date.now();
  const [rows] = await deps.pool.query<RowDataPacket[]>(
    `SELECT id FROM event_broadcasts
     WHERE (status = 'scheduled' AND scheduled_at <= UTC_TIMESTAMP())
        OR (status = 'sending' AND updated_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 MINUTE))
     ORDER BY COALESCE(scheduled_at, created_at) ASC
     LIMIT 10`,
  );
  const results: Array<{ id: number; status: string; pending: number }> = [];
  for (const r of rows) {
    const left = budgetMs - (Date.now() - started);
    if (left < 3_000) break;
    const out = await processBroadcast(deps, Number(r.id), left);
    results.push({ id: Number(r.id), ...out });
  }
  return { processed: results.length, results };
}

// ── Routes ───────────────────────────────────────────────────────────────────

function registerBroadcastRoutes(
  app: Express,
  deps: EventBroadcastDeps,
  basePath: "organizer" | "admin",
  requireAuth: RequestHandler,
): void {
  const prefix = `/api/${basePath}/events/:eventId/broadcasts`;

  async function authorize(
    req: AuthedRequest,
    res: Response,
    eventId: number,
  ): Promise<{ ok: true; ctx: EventContext } | { ok: false }> {
    const locale = deps.normalizeLocale(
      typeof req.headers["accept-language"] === "string" ? req.headers["accept-language"] : undefined,
    );
    const ctx = await loadEventContext(deps.pool, eventId, locale);
    if (!ctx) {
      res.status(404).json({ error: "Event not found" });
      return { ok: false };
    }
    if (basePath === "organizer") {
      const organizerId = req.auth!.organizerId;
      if (!organizerId || organizerId !== ctx.organizerId) {
        res.status(404).json({ error: "Event not found" });
        return { ok: false };
      }
      const role = await getOrganizerMemberRole(deps.pool, req.auth!.id, organizerId);
      if (!role || !canOrganizerEditEvents(role)) {
        res.status(403).json({ error: "Insufficient permissions" });
        return { ok: false };
      }
      if (!(await assertMemberCanAccessEvent(deps.pool, req.auth!.id, organizerId, eventId))) {
        res.status(404).json({ error: "Event not found" });
        return { ok: false };
      }
    }
    return { ok: true, ctx };
  }

  async function loadOwnBroadcast(eventId: number, uuid: string) {
    const [rows] = await deps.pool.query<RowDataPacket[]>(
      `SELECT * FROM event_broadcasts WHERE event_id = ? AND public_uuid = ? LIMIT 1`,
      [eventId, uuid],
    );
    return rows[0] ?? null;
  }

  async function sendResponse(id: number): Promise<EventBroadcastSendResponse> {
    const [[row]] = await deps.pool.query<RowDataPacket[]>(`SELECT * FROM event_broadcasts WHERE id = ? LIMIT 1`, [id]);
    const mapped = mapBroadcastRow(row);
    return {
      broadcast: mapped,
      recipientCount: mapped.recipientCount,
      pending: Math.max(0, mapped.recipientCount - mapped.sentCount - mapped.failedCount),
    };
  }

  const fromDisplay = (ctx: EventContext) => buildOrganizerBroadcastFrom(ctx.organizerName, deps.fromEmail);

  app.get(prefix, requireAuth, async (req: AuthedRequest, res) => {
    const eventId = routeEventId(req.params.eventId);
    if (!eventId) return res.status(400).json({ error: "Invalid event id" });
    const auth = await authorize(req, res, eventId);
    if (!auth.ok) return;
    const [rows] = await deps.pool.query<RowDataPacket[]>(
      `SELECT * FROM event_broadcasts WHERE event_id = ? ORDER BY created_at DESC LIMIT 50`,
      [eventId],
    );
    res.json({ broadcasts: rows.map(mapBroadcastRow) } satisfies EventBroadcastListResponse);
  });

  app.get(`${prefix}/audience`, requireAuth, async (req: AuthedRequest, res) => {
    const eventId = routeEventId(req.params.eventId);
    if (!eventId) return res.status(400).json({ error: "Invalid event id" });
    const auth = await authorize(req, res, eventId);
    if (!auth.ok) return;
    const { recipients, skippedUnsubscribed } = await loadAudience(deps.pool, eventId, auth.ctx.organizerId);
    res.json({
      audienceType: "confirmed",
      recipientCount: recipients.length,
      unsubscribedCount: skippedUnsubscribed,
      fromDisplay: fromDisplay(auth.ctx),
      replyTo: auth.ctx.organizerEmail,
    } satisfies EventBroadcastAudienceResponse);
  });

  app.get(`${prefix}/templates`, requireAuth, async (req: AuthedRequest, res) => {
    const eventId = routeEventId(req.params.eventId);
    if (!eventId) return res.status(400).json({ error: "Invalid event id" });
    const auth = await authorize(req, res, eventId);
    if (!auth.ok) return;
    const eventDateLabel = formatEventDateLabel(auth.ctx.eventStartDate, auth.ctx.eventTimeZone, auth.ctx.locale);
    const templates = EVENT_BROADCAST_TEMPLATE_KEYS.map((key) => ({
      key,
      ...buildEventBroadcastTemplate(key, auth.ctx.locale, {
        eventTitle: auth.ctx.eventTitle,
        organizerName: auth.ctx.organizerName,
        eventDateLabel,
        eventLocation: auth.ctx.eventLocation,
      }),
    }));
    res.json({ templates } satisfies EventBroadcastTemplatesResponse);
  });

  app.post(`${prefix}/preview`, requireAuth, async (req: AuthedRequest, res) => {
    const eventId = routeEventId(req.params.eventId);
    if (!eventId) return res.status(400).json({ error: "Invalid event id" });
    const auth = await authorize(req, res, eventId);
    if (!auth.ok) return;
    const body = (req.body ?? {}) as EventBroadcastPreviewRequest;
    const subject = String(body.subject ?? "").trim();
    const contentHtml = String(body.contentHtml ?? "").trim();
    const preheader = String(body.preheader ?? subject).trim();
    const title = String(body.title ?? subject).trim();
    if (!subject || !contentHtml) {
      return res.status(400).json({ error: "subject and contentHtml required" });
    }
    const html = buildEventBroadcastEmail({
      locale: auth.ctx.locale,
      preheader,
      title,
      bodyHtml: contentHtml,
      organizerName: auth.ctx.organizerName,
      appUrl: deps.appUrl,
      previewMode: true,
    });
    res.json({
      html,
      fromDisplay: fromDisplay(auth.ctx),
      replyTo: auth.ctx.organizerEmail,
      subject,
    } satisfies EventBroadcastPreviewResponse);
  });

  app.post(prefix, requireAuth, async (req: AuthedRequest, res) => {
    const eventId = routeEventId(req.params.eventId);
    if (!eventId) return res.status(400).json({ error: "Invalid event id" });
    const auth = await authorize(req, res, eventId);
    if (!auth.ok) return;
    const ctx = auth.ctx;

    const body = (req.body ?? {}) as CreateEventBroadcastRequest;
    const subject = String(body.subject ?? "").trim();
    const contentHtml = String(body.contentHtml ?? "").trim();
    const preheader = String(body.preheader ?? subject).trim().slice(0, 500);
    const title = String(body.title ?? subject).trim().slice(0, 500);
    const sendMode = body.sendMode === "scheduled" ? "scheduled" : "now";
    const scheduledAt = sendMode === "scheduled" && body.scheduledAt ? new Date(body.scheduledAt) : null;
    const idempotencyKey = String(body.idempotencyKey ?? "").trim().slice(0, 64) || null;

    if (body.notMarketingConfirmed !== true) {
      return res.status(400).json({
        error: "Confirm this notice is about the event and is not advertising",
        code: "broadcast_not_marketing_required",
      });
    }
    if (!subject || subject.length > 500) return res.status(400).json({ error: "subject required (max 500)" });
    if (!contentHtml) return res.status(400).json({ error: "contentHtml required" });
    if (sendMode === "scheduled") {
      if (!scheduledAt || Number.isNaN(scheduledAt.getTime())) {
        return res.status(400).json({ error: "scheduledAt required for scheduled send" });
      }
      if (scheduledAt.getTime() <= Date.now() + 60_000) {
        return res.status(400).json({ error: "scheduledAt must be at least 1 minute in the future" });
      }
    }

    // Same request twice (double click, retry, second tab) → the first notice, never a second send.
    if (idempotencyKey) {
      const [dup] = await deps.pool.query<RowDataPacket[]>(
        `SELECT id FROM event_broadcasts WHERE event_id = ? AND idempotency_key = ? LIMIT 1`,
        [eventId, idempotencyKey],
      );
      if (dup[0]) return res.status(200).json(await sendResponse(Number(dup[0].id)));
    }

    const { recipients } = await loadAudience(deps.pool, eventId, ctx.organizerId);
    if (recipients.length === 0) {
      return res.status(400).json({ error: "No confirmed registrants with email for this event", code: "broadcast_no_recipients" });
    }

    const renderedHtml = buildEventBroadcastEmail({
      locale: ctx.locale,
      preheader,
      title,
      bodyHtml: contentHtml,
      organizerName: ctx.organizerName,
      appUrl: deps.appUrl,
      previewMode: false,
    });

    let insertId: number;
    try {
      const [insert] = await deps.pool.query<ResultSetHeader>(
        `INSERT INTO event_broadcasts
           (public_uuid, idempotency_key, event_id, organizer_id, created_by_member_id, created_by_admin_id,
            audience_type, template_key, subject, preheader, title, content_html, rendered_html, from_display,
            reply_to, status, send_mode, scheduled_at, recipient_count, not_marketing_confirmed_at)
         VALUES (?, ?, ?, ?, ?, ?, 'confirmed', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())`,
        [
          deps.newPublicUuid(),
          idempotencyKey,
          eventId,
          ctx.organizerId,
          basePath === "organizer" ? (req.auth?.id ?? null) : null,
          basePath === "admin" ? (req.auth?.id ?? null) : null,
          body.templateKey ?? null,
          subject,
          preheader,
          title,
          contentHtml,
          renderedHtml,
          fromDisplay(ctx),
          ctx.organizerEmail,
          sendMode === "scheduled" ? "scheduled" : "sending",
          sendMode,
          scheduledAt,
          recipients.length,
        ],
      );
      insertId = insert.insertId;
    } catch (err) {
      // Concurrent duplicate (same idempotency key) won the race: answer with it.
      if ((err as { code?: string }).code === "ER_DUP_ENTRY" && idempotencyKey) {
        const [dup] = await deps.pool.query<RowDataPacket[]>(
          `SELECT id FROM event_broadcasts WHERE event_id = ? AND idempotency_key = ? LIMIT 1`,
          [eventId, idempotencyKey],
        );
        if (dup[0]) return res.status(200).json(await sendResponse(Number(dup[0].id)));
      }
      throw err;
    }

    if (sendMode === "now") {
      await snapshotRecipients(deps.pool, insertId, eventId, ctx.organizerId);
      await processBroadcast(deps, insertId);
    }
    res.status(201).json(await sendResponse(insertId));
  });

  /** Keep sending a large notice (the UI calls this until nothing is pending). */
  app.post(`${prefix}/:uuid/continue`, requireAuth, async (req: AuthedRequest, res) => {
    const eventId = routeEventId(req.params.eventId);
    if (!eventId) return res.status(400).json({ error: "Invalid event id" });
    const auth = await authorize(req, res, eventId);
    if (!auth.ok) return;
    const row = await loadOwnBroadcast(eventId, String(req.params.uuid));
    if (!row) return res.status(404).json({ error: "Notice not found" });
    if (row.status === "sending") await processBroadcast(deps, Number(row.id));
    res.json(await sendResponse(Number(row.id)));
  });

  /** Cancel a scheduled notice before it goes out. */
  app.post(`${prefix}/:uuid/cancel`, requireAuth, async (req: AuthedRequest, res) => {
    const eventId = routeEventId(req.params.eventId);
    if (!eventId) return res.status(400).json({ error: "Invalid event id" });
    const auth = await authorize(req, res, eventId);
    if (!auth.ok) return;
    const row = await loadOwnBroadcast(eventId, String(req.params.uuid));
    if (!row) return res.status(404).json({ error: "Notice not found" });
    const [upd] = await deps.pool.query<ResultSetHeader>(
      `UPDATE event_broadcasts SET status = 'cancelled'
       WHERE id = ? AND status = 'scheduled' AND (lock_until IS NULL OR lock_until < UTC_TIMESTAMP())`,
      [row.id],
    );
    if (upd.affectedRows !== 1) {
      return res.status(409).json({ error: "Only scheduled notices that have not started can be cancelled", code: "broadcast_not_cancellable" });
    }
    res.json(await sendResponse(Number(row.id)));
  });
}

type UnsubscribeView = "confirm" | "done" | "invalid";

function unsubscribePage(locale: "es" | "en", view: UnsubscribeView, organizerName: string | null, token = ""): string {
  const es = locale !== "en";
  const org = organizerName ?? (es ? "este organizador" : "this organizer");
  const copy = {
    confirm: {
      title: es ? "¿Dejar de recibir avisos?" : "Stop receiving notices?",
      body: es
        ? `Dejarás de recibir avisos por correo de ${org} enviados a través de Triboo. Tus inscripciones y comprobantes no cambian.`
        : `You will stop receiving email notices from ${org} sent through Triboo. Your registrations and receipts are not affected.`,
    },
    done: {
      title: es ? "Listo, ya no recibirás avisos" : "Done, you won't get these notices anymore",
      body: es
        ? `Ya no recibirás avisos por correo de ${org} enviados a través de Triboo. Tus inscripciones y comprobantes no cambian.`
        : `You will no longer receive email notices from ${org} sent through Triboo. Your registrations and receipts are not affected.`,
    },
    invalid: {
      title: es ? "Enlace no válido" : "Invalid link",
      body: es ? "El enlace está incompleto o ya no es válido." : "This link is incomplete or no longer valid.",
    },
  }[view];
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
  // A plain GET never unsubscribes (mail scanners open links): the button POSTs.
  const form =
    view === "confirm"
      ? `<form method="post" action="/api/public/event-notices/unsubscribe?t=${encodeURIComponent(token)}" style="margin-top:20px;">
<button type="submit" style="background:#FF5A1F;color:#fff;border:0;border-radius:12px;padding:12px 20px;font-weight:700;font-size:15px;cursor:pointer;">${es ? "Sí, dejar de recibir avisos" : "Yes, stop notices"}</button></form>`
      : "";
  return `<!DOCTYPE html><html lang="${es ? "es" : "en"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(copy.title)}</title></head>
<body style="margin:0;background:#05070D;color:#fff;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:24px;">
<main style="max-width:440px;text-align:center;"><h1 style="font-size:22px;margin:0 0 12px;">${esc(copy.title)}</h1><p style="color:#A3A3A3;line-height:1.5;margin:0;">${esc(copy.body)}</p>${form}</main></body></html>`;
}

export function registerEventBroadcastRoutes(app: Express, deps: EventBroadcastDeps): void {
  registerBroadcastRoutes(app, deps, "organizer", deps.requireOrganizer);
  registerBroadcastRoutes(app, deps, "admin", deps.requireAdmin);

  async function unsubscribe(req: Request, res: Response) {
    const token = String((req.query.t as string) ?? "");
    const parsed = verifyBroadcastUnsubscribeToken(deps.unsubscribeSecret, token);
    const locale = deps.normalizeLocale(
      typeof req.headers["accept-language"] === "string" ? req.headers["accept-language"] : undefined,
    );
    if (!parsed) {
      return req.method === "POST"
        ? res.status(400).json({ ok: false })
        : res.status(400).type("html").send(unsubscribePage(locale, "invalid", null));
    }
    const [[org]] = await deps.pool.query<RowDataPacket[]>(`SELECT name FROM organizers WHERE id = ? LIMIT 1`, [parsed.organizerId]);
    const orgName = org?.name ? String(org.name) : null;
    if (req.method !== "POST") {
      return res.status(200).type("html").send(unsubscribePage(locale, "confirm", orgName, token));
    }
    await deps.pool.query(
      `INSERT IGNORE INTO event_broadcast_unsubscribes (organizer_id, email, event_id) VALUES (?, ?, ?)`,
      [parsed.organizerId, parsed.email.toLowerCase(), parsed.eventId || null],
    );
    // RFC 8058 one-click (mail app) posts "List-Unsubscribe=One-Click"; the page button posts nothing.
    const oneClick = String((req.body as Record<string, unknown> | undefined)?.["List-Unsubscribe"] ?? "") === "One-Click";
    if (oneClick) return res.status(200).json({ ok: true });
    res.status(200).type("html").send(unsubscribePage(locale, "done", orgName));
  }
  app.get("/api/public/event-notices/unsubscribe", unsubscribe);
  app.post("/api/public/event-notices/unsubscribe", unsubscribe);
}
