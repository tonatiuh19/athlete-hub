/**
 * Organizer marketing trackers on the public event page + checkout (Meta Pixel, GA4, TikTok
 * Pixel, Google Ads). Scripts are built from validated IDs only — never organizer-supplied code.
 *
 * Privacy (shared/eventTracking.ts): events carry event / amount / currency / dedup id only.
 * No name, email, phone, birth date, or minor data is ever passed to a tracker.
 *
 * Scope: active only while an event page is mounted. Per-pixel calls (`trackSingle`,
 * `send_to`, `ttq.instance`) keep one organizer's pixel from seeing another event's activity,
 * and leaving the page disables GA4 (`ga-disable-*`) so SPA navigation stops reporting.
 */
import {
  hasAnyPublicTracker,
  isValidTrackingId,
  purchaseDedupId,
  type PublicEventTracking,
} from "@shared/eventTracking";

type AnyFn = (...args: unknown[]) => void;
type TrackerWindow = Window & {
  fbq?: AnyFn & { queue?: unknown[]; callMethod?: AnyFn; loaded?: boolean; version?: string; push?: AnyFn; disablePushState?: boolean };
  _fbq?: unknown;
  dataLayer?: unknown[];
  gtag?: AnyFn;
  TiktokAnalyticsObject?: string;
  ttq?: TikTokQueue;
  /** Local, in-page log of what was sent (debug / tests). Never leaves the browser. */
  __tribooTracking?: TrackedEvent[];
  [key: `ga-disable-${string}`]: boolean | undefined;
};

type TikTokQueue = unknown[] & {
  methods?: string[];
  _i?: Record<string, unknown[]>;
  _t?: Record<string, number>;
  _o?: Record<string, unknown>;
  load?: (id: string) => void;
  instance?: (id: string) => Record<string, AnyFn>;
  [k: string]: unknown;
};

export interface TrackedEvent {
  provider: "meta" | "ga4" | "tiktok" | "google_ads";
  id: string;
  name: string;
  params: Record<string, unknown>;
}

export interface EventTrackingSubject {
  eventPublicUuid: string;
  eventTitle: string;
  currency: string;
}

const w = (): TrackerWindow => window as unknown as TrackerWindow;

let active: { config: PublicEventTracking; subject: EventTrackingSubject } | null = null;
const loadedMeta = new Set<string>();
const loadedGtag = new Set<string>();
const loadedTiktok = new Set<string>();
const firedOnce = new Set<string>();

function log(e: TrackedEvent) {
  const win = w();
  (win.__tribooTracking ??= []).push(e);
}

function injectScript(src: string, marker: string) {
  if (document.querySelector(`script[data-triboo-tracker="${marker}"]`)) return;
  const s = document.createElement("script");
  s.async = true;
  s.src = src;
  s.dataset.tribooTracker = marker;
  document.head.appendChild(s);
}

function ensureFbq() {
  const win = w();
  if (win.fbq) return;
  const n = function (...args: unknown[]) {
    if (n.callMethod) n.callMethod(...args);
    else n.queue!.push(args);
  } as NonNullable<TrackerWindow["fbq"]>;
  n.push = n;
  n.loaded = true;
  n.version = "2.0";
  n.queue = [];
  // We send PageView ourselves, only on event pages: no automatic SPA history PageViews.
  n.disablePushState = true;
  win.fbq = n;
  if (!win._fbq) win._fbq = n;
  injectScript("https://connect.facebook.net/en_US/fbevents.js", "meta");
}

function ensureGtag() {
  const win = w();
  if (win.gtag) return;
  win.dataLayer = win.dataLayer || [];
  win.gtag = function (...args: unknown[]) {
    // gtag.js expects the real `arguments` object.
    // eslint-disable-next-line prefer-rest-params
    win.dataLayer!.push(arguments);
    void args;
  };
  win.gtag("js", new Date());
}

function ensureTiktok(pixelId: string) {
  const win = w();
  if (!win.ttq) {
    win.TiktokAnalyticsObject = "ttq";
    const ttq = [] as unknown as TikTokQueue;
    ttq.methods = ["page", "track", "identify", "instances", "debug", "on", "off", "once", "ready", "alias", "group", "enableCookie", "disableCookie"];
    const setAndDefer = (target: Record<string, unknown> | unknown[], method: string) => {
      (target as Record<string, unknown>)[method] = (...args: unknown[]) => {
        (target as unknown[]).push([method, ...args]);
      };
    };
    for (const m of ttq.methods) setAndDefer(ttq, m);
    ttq.instance = (id: string) => {
      const e = (ttq._i?.[id] ?? []) as unknown as Record<string, AnyFn>;
      for (const m of ttq.methods!) setAndDefer(e as unknown as unknown[], m);
      return e;
    };
    ttq.load = (id: string) => {
      const src = "https://analytics.tiktok.com/i18n/pixel/events.js";
      ttq._i = ttq._i || {};
      ttq._i[id] = [];
      (ttq._i[id] as unknown as { _u: string })._u = src;
      ttq._t = ttq._t || {};
      ttq._t[id] = Date.now();
      ttq._o = ttq._o || {};
      ttq._o[id] = {};
      injectScript(`${src}?sdkid=${encodeURIComponent(id)}&lib=ttq`, `tiktok-${id}`);
    };
    win.ttq = ttq;
  }
  if (!loadedTiktok.has(pixelId)) {
    win.ttq!.load!(pixelId);
    loadedTiktok.add(pixelId);
  }
}

function setGaEnabled(config: PublicEventTracking | null, enabled: boolean) {
  const win = w();
  for (const id of [config?.ga4MeasurementId, config?.googleAdsConversionId]) {
    if (id) win[`ga-disable-${id}`] = !enabled;
  }
}

/** Load + enable this event's trackers (idempotent). Fires PageView / ViewContent once per mount. */
export function activateEventTracking(config: PublicEventTracking | null | undefined, subject: EventTrackingSubject): void {
  if (typeof window === "undefined") return;
  if (active) deactivateEventTracking();
  if (!hasAnyPublicTracker(config)) return;
  // Defense in depth: the server validates too; anything odd is simply not loaded.
  const c: PublicEventTracking = {
    metaPixelId: isValidTrackingId("metaPixelId", config.metaPixelId) ? config.metaPixelId : null,
    ga4MeasurementId: isValidTrackingId("ga4MeasurementId", config.ga4MeasurementId) ? config.ga4MeasurementId : null,
    tiktokPixelId: isValidTrackingId("tiktokPixelId", config.tiktokPixelId) ? config.tiktokPixelId : null,
    googleAdsConversionId: isValidTrackingId("googleAdsConversionId", config.googleAdsConversionId) ? config.googleAdsConversionId : null,
    googleAdsConversionLabel: isValidTrackingId("googleAdsConversionLabel", config.googleAdsConversionLabel) ? config.googleAdsConversionLabel : null,
  };
  if (!hasAnyPublicTracker(c)) return;
  active = { config: c, subject };
  rememberClickIds();

  const win = w();
  if (c.metaPixelId) {
    ensureFbq();
    if (!loadedMeta.has(c.metaPixelId)) {
      // No automatic events / form-field scraping: only what we send explicitly.
      win.fbq!("set", "autoConfig", false, c.metaPixelId);
      win.fbq!("init", c.metaPixelId);
      loadedMeta.add(c.metaPixelId);
    }
  }
  const gtagIds = [c.ga4MeasurementId, c.googleAdsConversionId].filter(Boolean) as string[];
  if (gtagIds.length) {
    ensureGtag();
    setGaEnabled(c, true);
    for (const id of gtagIds) {
      if (!loadedGtag.has(id)) {
        win.gtag!("config", id, { send_page_view: false });
        loadedGtag.add(id);
      }
    }
    injectScript(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gtagIds[0])}`, "gtag");
  }
  if (c.tiktokPixelId) ensureTiktok(c.tiktokPixelId);

  send("PageView", {});
  send("ViewContent", {});
}

/** Called when the event page unmounts: no further events, GA4 stops collecting. */
export function deactivateEventTracking(): void {
  if (!active) return;
  setGaEnabled(active.config, false);
  active = null;
}

export function isEventTrackingActive(): boolean {
  return active !== null;
}

export function activeTrackingConfig(): PublicEventTracking | null {
  return active?.config ?? null;
}

type StdEvent = "PageView" | "ViewContent" | "InitiateCheckout" | "Purchase" | "CompleteRegistration";

function send(name: StdEvent, extra: { value?: number; dedupId?: string; orderId?: string }) {
  if (!active) return;
  const { config: c, subject } = active;
  const win = w();
  const value = extra.value;
  const currency = subject.currency || "MXN";
  const base: Record<string, unknown> = {
    content_ids: [subject.eventPublicUuid],
    content_name: subject.eventTitle,
    content_type: "product",
    ...(value !== undefined ? { value, currency } : {}),
  };

  if (c.metaPixelId && win.fbq) {
    const params = name === "PageView" ? {} : base;
    const opts = extra.dedupId ? { eventID: extra.dedupId } : undefined;
    win.fbq("trackSingle", c.metaPixelId, name, params, ...(opts ? [opts] : []));
    log({ provider: "meta", id: c.metaPixelId, name, params: { ...params, ...(opts ?? {}) } });
  }

  if (c.ga4MeasurementId && win.gtag) {
    const gaName = { PageView: "page_view", ViewContent: "view_item", InitiateCheckout: "begin_checkout", Purchase: "purchase", CompleteRegistration: "sign_up" }[name];
    const params: Record<string, unknown> = {
      send_to: c.ga4MeasurementId,
      ...(name === "PageView"
        ? { page_location: `${window.location.origin}${window.location.pathname}`, page_title: subject.eventTitle }
        : { items: [{ item_id: subject.eventPublicUuid, item_name: subject.eventTitle }] }),
      ...(value !== undefined ? { value, currency } : {}),
      ...(extra.orderId ? { transaction_id: extra.orderId } : {}),
    };
    win.gtag("event", gaName, params);
    log({ provider: "ga4", id: c.ga4MeasurementId, name: gaName, params });
  }

  if (c.tiktokPixelId && win.ttq?.instance) {
    const inst = win.ttq.instance(c.tiktokPixelId);
    if (name === "PageView") {
      inst.page();
      log({ provider: "tiktok", id: c.tiktokPixelId, name: "Page", params: {} });
    } else {
      const ttName = { ViewContent: "ViewContent", InitiateCheckout: "InitiateCheckout", Purchase: "CompletePayment", CompleteRegistration: "CompleteRegistration" }[name];
      const params: Record<string, unknown> = {
        contents: [{ content_id: subject.eventPublicUuid, content_name: subject.eventTitle, quantity: 1 }],
        content_type: "product",
        ...(value !== undefined ? { value, currency } : {}),
      };
      const opts = extra.dedupId ? { event_id: extra.dedupId } : undefined;
      inst.track(ttName, params, ...(opts ? [opts] : []));
      log({ provider: "tiktok", id: c.tiktokPixelId, name: ttName, params: { ...params, ...(opts ?? {}) } });
    }
  }

  if (c.googleAdsConversionId && c.googleAdsConversionLabel && win.gtag && name === "Purchase") {
    const params: Record<string, unknown> = {
      send_to: `${c.googleAdsConversionId}/${c.googleAdsConversionLabel}`,
      ...(value !== undefined ? { value, currency } : {}),
      ...(extra.orderId ? { transaction_id: extra.orderId } : {}),
    };
    win.gtag("event", "conversion", params);
    log({ provider: "google_ads", id: c.googleAdsConversionId, name: "conversion", params });
  }
}

export function trackInitiateCheckout(input: { amountCents: number; paymentPublicUuid: string }): void {
  const key = `ic.${input.paymentPublicUuid}`;
  if (firedOnce.has(key)) return;
  firedOnce.add(key);
  send("InitiateCheckout", { value: input.amountCents / 100, dedupId: `checkout.${input.paymentPublicUuid}` });
}

/** Paid → Purchase (same dedup id as the server event); free → CompleteRegistration. */
export function trackRegistrationCompleted(input: { amountCents: number; paymentPublicUuid: string }): void {
  const key = `done.${input.paymentPublicUuid}`;
  if (firedOnce.has(key)) return;
  firedOnce.add(key);
  if (input.amountCents > 0) {
    send("Purchase", {
      value: input.amountCents / 100,
      dedupId: purchaseDedupId(input.paymentPublicUuid),
      orderId: input.paymentPublicUuid,
    });
  } else {
    send("CompleteRegistration", { value: 0, dedupId: `registration.${input.paymentPublicUuid}` });
  }
}

// ─── Ad cookie ids for the server-side Purchase ─────────────────────────────

const CLICK_IDS_KEY = "triboo.adClickIds";

function rememberClickIds() {
  try {
    const q = new URLSearchParams(window.location.search);
    const fbclid = q.get("fbclid");
    const ttclid = q.get("ttclid");
    if (!fbclid && !ttclid) return;
    const prev = JSON.parse(sessionStorage.getItem(CLICK_IDS_KEY) || "{}") as Record<string, unknown>;
    sessionStorage.setItem(
      CLICK_IDS_KEY,
      JSON.stringify({
        ...prev,
        ...(fbclid ? { fbclid, fbclidAt: Date.now() } : {}),
        ...(ttclid ? { ttclid } : {}),
      }),
    );
  } catch {
    /* storage blocked */
  }
}

function readCookie(name: string): string | null {
  const m = document.cookie.match(new RegExp(`(?:^|; )${name.replace(/[.$?*|{}()[\]\\/+^]/g, "\\$&")}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : null;
}

/** Browser ad identifiers only (no personal data). null when no server-capable tracker is active. */
export function collectAdCookieIds(): { fbp: string | null; fbc: string | null; ttp: string | null; ttclid: string | null; pageUrl: string } | null {
  if (!active || (!active.config.metaPixelId && !active.config.tiktokPixelId)) return null;
  let stored: { fbclid?: string; fbclidAt?: number; ttclid?: string } = {};
  try {
    stored = JSON.parse(sessionStorage.getItem(CLICK_IDS_KEY) || "{}");
  } catch {
    /* ignore */
  }
  const fbc = readCookie("_fbc") ?? (stored.fbclid ? `fb.1.${stored.fbclidAt ?? Date.now()}.${stored.fbclid}` : null);
  return {
    fbp: readCookie("_fbp"),
    fbc,
    ttp: readCookie("_ttp"),
    ttclid: stored.ttclid ?? null,
    pageUrl: `${window.location.origin}${window.location.pathname}`,
  };
}

/** Test-only reset. */
export function __resetEventTrackingForTests(): void {
  active = null;
  loadedMeta.clear();
  loadedGtag.clear();
  loadedTiktok.clear();
  firedOnce.clear();
}
