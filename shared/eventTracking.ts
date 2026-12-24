/**
 * Organizer marketing trackers for an event (Meta Pixel, GA4, TikTok Pixel, Google Ads).
 *
 * Rules (see DESIGN_SYSTEM.md › Marketing trackers):
 * - Organizers paste IDs only, never script/HTML — every ID is validated against a strict pattern
 *   so nothing they type can become code on the page.
 * - Trackers load only on that event's public page + its checkout (never portals / other pages).
 * - No personal data is sent to any tracker: no name, email, phone, birth date or minor info.
 *   Browser events carry event / amount / currency / an anonymous dedup id; server events add only
 *   the browser's own ad cookie ids (fbp/fbc/ttp) and user agent.
 */

export const TRACKING_PROVIDERS = ["meta", "ga4", "tiktok", "google_ads"] as const;
export type TrackingProvider = (typeof TRACKING_PROVIDERS)[number];

/** Providers with a server-side (Conversions / Events API) channel. */
export const SERVER_TRACKING_PROVIDERS = ["meta", "tiktok"] as const;
export type ServerTrackingProvider = (typeof SERVER_TRACKING_PROVIDERS)[number];

export const TRACKING_ID_PATTERNS = {
  metaPixelId: /^\d{8,20}$/,
  ga4MeasurementId: /^G-[A-Z0-9]{4,16}$/,
  tiktokPixelId: /^[A-Z0-9]{10,32}$/,
  googleAdsConversionId: /^AW-\d{6,14}$/,
  googleAdsConversionLabel: /^[A-Za-z0-9_-]{4,64}$/,
  /** Server tokens: opaque, no whitespace. */
  serverToken: /^[A-Za-z0-9_\-.|]{20,600}$/,
  testEventCode: /^[A-Za-z0-9_-]{3,64}$/,
} as const;

export type TrackingIdField = Exclude<keyof typeof TRACKING_ID_PATTERNS, "serverToken" | "testEventCode">;

/** Trim + uppercase where the provider's IDs are uppercase; empty → null. */
export function normalizeTrackingId(field: TrackingIdField, raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  let v = String(raw).trim();
  if (!v) return null;
  if (field === "ga4MeasurementId" || field === "tiktokPixelId" || field === "googleAdsConversionId") {
    v = v.toUpperCase();
  }
  return v;
}

export function isValidTrackingId(field: TrackingIdField, value: string | null): boolean {
  if (value === null) return true;
  return TRACKING_ID_PATTERNS[field].test(value);
}

/** What the public event page receives (IDs only; no tokens; null = no trackers). */
export interface PublicEventTracking {
  metaPixelId: string | null;
  ga4MeasurementId: string | null;
  tiktokPixelId: string | null;
  googleAdsConversionId: string | null;
  googleAdsConversionLabel: string | null;
}

export function hasAnyPublicTracker(t: PublicEventTracking | null | undefined): t is PublicEventTracking {
  return Boolean(
    t && (t.metaPixelId || t.ga4MeasurementId || t.tiktokPixelId || t.googleAdsConversionId),
  );
}

/** Staff view of the settings. Tokens are write-only: only "configured" + last 4 chars. */
export interface StaffEventTrackingSettings {
  eventId: number;
  isEnabled: boolean;
  metaPixelId: string | null;
  metaCapiTokenConfigured: boolean;
  metaCapiTokenLast4: string | null;
  ga4MeasurementId: string | null;
  tiktokPixelId: string | null;
  tiktokAccessTokenConfigured: boolean;
  tiktokAccessTokenLast4: string | null;
  googleAdsConversionId: string | null;
  googleAdsConversionLabel: string | null;
  adminDisabled: boolean;
  adminDisabledReason: string | null;
  updatedAt: string | null;
  /** Server Purchase sends for this event (last 30 days). */
  serverStats: { sent: number; failed: number; dryRun: number };
}

/**
 * Update body. For tokens: omit = keep, null/"" = remove, string = replace.
 * IDs: null/"" = remove.
 */
export interface StaffEventTrackingUpdateRequest {
  isEnabled?: boolean;
  metaPixelId?: string | null;
  metaCapiToken?: string | null;
  ga4MeasurementId?: string | null;
  tiktokPixelId?: string | null;
  tiktokAccessToken?: string | null;
  googleAdsConversionId?: string | null;
  googleAdsConversionLabel?: string | null;
}

export interface StaffEventTrackingTestRequest {
  provider: ServerTrackingProvider;
  /** Events Manager "test event code" — sends a visible test event instead of only checking access. */
  testEventCode?: string;
}

export interface StaffEventTrackingTestResponse {
  ok: boolean;
  provider: ServerTrackingProvider;
  /** "verified" = token + pixel accepted; "test_event_sent" = test event delivered; "dry_run" = not live env. */
  result: "verified" | "test_event_sent" | "dry_run" | "failed";
  message?: string;
}

export interface AdminEventTrackingLockRequest {
  disabled: boolean;
  reason?: string | null;
}

/** Browser → server after checkout starts (ad cookie ids only). */
export interface CheckoutTrackingContextRequest {
  paymentPublicUuid: string;
  fbp?: string | null;
  fbc?: string | null;
  ttp?: string | null;
  ttclid?: string | null;
  pageUrl?: string | null;
}

/** Shared dedup id: browser Purchase and server Purchase use the same value. */
export function purchaseDedupId(paymentPublicUuid: string): string {
  return `purchase.${paymentPublicUuid}`;
}

/** Cookie-id sanity (fbp "fb.1.<ts>.<rand>", fbc "fb.1.<ts>.<fbclid>", ttp opaque). */
export function sanitizeAdCookieId(raw: unknown, max = 255): string | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim();
  if (!v || v.length > max) return null;
  return /^[A-Za-z0-9._\-]+$/.test(v) ? v : null;
}

/** Drop query string + hash so no token/PII in a URL ever reaches a tracker from the server. */
export function stripUrlQuery(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return `${u.origin}${u.pathname}`.slice(0, 1024);
  } catch {
    return null;
  }
}

export function tokenLast4(token: string): string {
  return token.slice(-4);
}
