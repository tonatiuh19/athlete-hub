import { describe, expect, it, vi } from "vitest";
import type { Pool } from "mysql2/promise";
import {
  isValidTrackingId,
  normalizeTrackingId,
  purchaseDedupId,
  sanitizeAdCookieId,
  stripUrlQuery,
} from "../../shared/eventTracking";
import {
  buildMetaPurchasePayload,
  buildTiktokPurchasePayload,
  buildTrackingPatch,
  dispatchPaymentConversions,
  loadPublicEventTracking,
} from "../../server/eventTracking";
import { encryptSecret } from "../../server/mercadoPago";

describe("tracking id validation", () => {
  it.each([
    ["metaPixelId", "123456789012345", true],
    ["metaPixelId", "1234", false],
    ["metaPixelId", "<script>", false],
    ["ga4MeasurementId", "G-ABC123", true],
    ["ga4MeasurementId", "UA-1-1", false],
    ["ga4MeasurementId", 'G-AB"x', false],
    ["tiktokPixelId", "CE2ETESTPIXEL12345", true],
    ["tiktokPixelId", "ce2e test", false],
    ["googleAdsConversionId", "AW-123456789", true],
    ["googleAdsConversionId", "AW-12a", false],
    ["googleAdsConversionLabel", "AbC_d-1", true],
    ["googleAdsConversionLabel", "a/b", false],
  ] as const)("%s %s → %s", (field, value, ok) => {
    expect(isValidTrackingId(field, normalizeTrackingId(field, value))).toBe(ok);
  });

  it("normalizes case + whitespace, empty → null", () => {
    expect(normalizeTrackingId("ga4MeasurementId", " g-abc123 ")).toBe("G-ABC123");
    expect(normalizeTrackingId("metaPixelId", "   ")).toBeNull();
    expect(normalizeTrackingId("tiktokPixelId", null)).toBeNull();
  });

  it("ad cookie ids and urls are sanitized", () => {
    expect(sanitizeAdCookieId("fb.1.1700000000000.123456")).toBe("fb.1.1700000000000.123456");
    expect(sanitizeAdCookieId("a b")).toBeNull();
    expect(sanitizeAdCookieId("x".repeat(300))).toBeNull();
    expect(sanitizeAdCookieId(42)).toBeNull();
    expect(stripUrlQuery("https://www.triboosport.com/events/x?email=a@b.c#h")).toBe("https://www.triboosport.com/events/x");
    expect(stripUrlQuery("javascript:alert(1)")).toBeNull();
  });
});

describe("buildTrackingPatch", () => {
  it("encrypts tokens and keeps only last 4", () => {
    const token = `EAA${"z".repeat(30)}WXYZ`;
    const r = buildTrackingPatch({ metaPixelId: "123456789012", metaCapiToken: token });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.patch.meta_pixel_id).toBe("123456789012");
    expect(String(r.patch.meta_capi_token_enc)).toMatch(/^v1:/);
    expect(String(r.patch.meta_capi_token_enc)).not.toContain(token);
    expect(r.patch.meta_capi_token_last4).toBe("WXYZ");
  });

  it("omitted token = keep; null/empty = remove", () => {
    const keep = buildTrackingPatch({ metaPixelId: "123456789012" });
    expect(keep.ok && "meta_capi_token_enc" in keep.patch).toBe(false);
    const rm = buildTrackingPatch({ metaCapiToken: "" });
    expect(rm.ok && rm.patch.meta_capi_token_enc).toBeNull();
  });

  it("rejects bad values with the field", () => {
    const r = buildTrackingPatch({ ga4MeasurementId: "<img src=x>" });
    expect(r).toEqual({ ok: false, err: expect.objectContaining({ code: "invalid_tracking_id", field: "ga4MeasurementId" }) });
    expect(buildTrackingPatch({ isEnabled: "yes" as unknown as boolean }).ok).toBe(false);
    expect(buildTrackingPatch({ metaPixelId: 123 as unknown as string }).ok).toBe(false);
  });
});

const payment = {
  paymentId: 7,
  publicUuid: "11111111-2222-3333-4444-555555555555",
  eventId: 9,
  eventPublicUuid: "eeeeeeee-2222-3333-4444-555555555555",
  eventSlug: "carrera",
  amountCents: 45050,
  currency: "MXN",
  paidAtSec: 1_766_000_000,
};
const ctx = { fbp: "fb.1.1.1", fbc: null, ttp: "ttp1", ttclid: null, userAgent: "UA", pageUrl: null };

describe("purchase payloads carry no personal data", () => {
  it("Meta", () => {
    const p = buildMetaPurchasePayload(payment, ctx, "https://www.triboosport.com/");
    const ev = p.data[0];
    expect(ev).toMatchObject({
      event_name: "Purchase",
      event_id: purchaseDedupId(payment.publicUuid),
      action_source: "website",
      event_source_url: "https://www.triboosport.com/events/carrera",
      custom_data: { currency: "MXN", value: 450.5, order_id: payment.publicUuid },
    });
    expect(Object.keys(ev.user_data).sort()).toEqual(["client_user_agent", "fbp"]);
  });

  it("TikTok", () => {
    const p = buildTiktokPurchasePayload(payment, ctx, "PIX123", "https://x.test");
    expect(p.event_source_id).toBe("PIX123");
    expect(p.data[0].event).toBe("CompletePayment");
    expect(Object.keys(p.data[0].user).sort()).toEqual(["ttp", "user_agent"]);
  });
});

// ── dispatch with a tiny in-memory pool ─────────────────────────────────────
type Send = { status: string; attempts: number; error: string | null };

function fakePool(opts: { status?: string; amount?: number; settings?: Record<string, unknown> | null; context?: Record<string, unknown> | null }) {
  const sends = new Map<string, Send>();
  const settings =
    opts.settings === undefined
      ? {
          event_id: 9,
          is_enabled: 1,
          admin_disabled: 0,
          meta_pixel_id: "123456789012",
          meta_capi_token_enc: encryptSecret("META_SECRET_TOKEN_1234567890"),
          tiktok_pixel_id: "TTPIXEL1234567",
          tiktok_access_token_enc: encryptSecret("TT_SECRET_TOKEN_1234567890"),
          ga4_measurement_id: "G-ABC123",
          google_ads_conversion_id: null,
          google_ads_conversion_label: null,
        }
      : opts.settings;
  const query = vi.fn(async (sql: string, params: unknown[] = []) => {
    const s = sql.replace(/\s+/g, " ").trim();
    if (s.startsWith("SELECT p.id, p.public_uuid")) {
      return [[{ id: 7, public_uuid: payment.publicUuid, event_id: 9, amount_cents: opts.amount ?? 45050, currency: "mxn", status: opts.status ?? "succeeded", is_simulation: 0, paid_ts: payment.paidAtSec, event_public_uuid: payment.eventPublicUuid, event_slug: "carrera" }]];
    }
    if (s.startsWith("SELECT * FROM event_tracking_settings")) return [settings ? [settings] : []];
    if (s.startsWith("SELECT fbp, fbc")) {
      return [opts.context === null ? [] : [opts.context ?? { fbp: "fb.1.1.1", fbc: null, ttp: "ttp1", ttclid: null, user_agent: "UA", page_url: null }]];
    }
    if (s.startsWith("INSERT IGNORE INTO payment_conversion_sends")) {
      const key = `${params[0]}:${params[1]}`;
      if (sends.has(key)) return [{ affectedRows: 0 }];
      sends.set(key, { status: "sending", attempts: 1, error: null });
      return [{ affectedRows: 1 }];
    }
    if (s.startsWith("UPDATE payment_conversion_sends SET status = 'sending'")) {
      const key = `${params[0]}:${params[1]}`;
      const cur = sends.get(key)!;
      if (cur.status === "failed" && cur.attempts < Number(params[2])) {
        cur.status = "sending";
        cur.attempts++;
        return [{ affectedRows: 1 }];
      }
      return [{ affectedRows: 0 }];
    }
    if (s.startsWith("UPDATE payment_conversion_sends SET status = ?")) {
      const key = `${params[4]}:${params[5]}`;
      const cur = sends.get(key)!;
      cur.status = String(params[0]);
      cur.error = (params[2] as string | null) ?? null;
      return [{ affectedRows: 1 }];
    }
    throw new Error(`unexpected SQL: ${s}`);
  });
  return { pool: { query } as unknown as Pool, sends, query };
}

function okFetch(body = '{"code":0}') {
  return vi.fn(async () => ({ ok: true, status: 200, text: async () => body }));
}

describe("dispatchPaymentConversions", () => {
  it("sends Meta + TikTok once (idempotent across confirm + webhook)", async () => {
    const { pool, sends } = fakePool({});
    const fetchImpl = okFetch();
    const deps = { pool, appUrl: "https://www.triboosport.com", fetchImpl, live: true };
    expect(await dispatchPaymentConversions(deps, payment.publicUuid)).toEqual({ meta: "sent", tiktok: "sent" });
    expect(await dispatchPaymentConversions(deps, payment.publicUuid)).toEqual({});
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(sends.get("7:meta")?.status).toBe("sent");

    const [metaUrl, metaInit] = fetchImpl.mock.calls[0] as unknown as [string, { body: string }];
    expect(metaUrl).toContain("graph.facebook.com/v21.0/123456789012/events");
    const body = JSON.parse(metaInit.body);
    expect(body.data[0].event_id).toBe(purchaseDedupId(payment.publicUuid));
    expect(body.data[0].custom_data.currency).toBe("MXN");
    const [, ttInit] = fetchImpl.mock.calls[1] as unknown as [string, { headers: Record<string, string> }];
    expect(ttInit.headers["Access-Token"]).toBe("TT_SECRET_TOKEN_1234567890");
  });

  it("dry run off production: nothing leaves the server", async () => {
    const { pool, sends } = fakePool({});
    const fetchImpl = okFetch();
    expect(await dispatchPaymentConversions({ pool, appUrl: "x", fetchImpl, live: false }, payment.publicUuid)).toEqual({ meta: "dry_run", tiktok: "dry_run" });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(sends.get("7:tiktok")?.status).toBe("dry_run");
  });

  it("failure is recorded without the token and retried later; never throws", async () => {
    const { pool, sends } = fakePool({});
    const failing = vi.fn(async () => ({ ok: false, status: 400, text: async () => "bad token META_SECRET_TOKEN_1234567890" }));
    const r1 = await dispatchPaymentConversions({ pool, appUrl: "x", fetchImpl: failing, live: true }, payment.publicUuid);
    expect(r1.meta).toBe("failed");
    expect(sends.get("7:meta")?.error).not.toContain("META_SECRET_TOKEN");
    const r2 = await dispatchPaymentConversions({ pool, appUrl: "x", fetchImpl: okFetch(), live: true }, payment.publicUuid);
    expect(r2.meta).toBe("sent");
    expect(sends.get("7:meta")?.attempts).toBe(2);

    const throwing = vi.fn(async () => {
      throw new Error("network down");
    });
    const { pool: p2 } = fakePool({});
    await expect(dispatchPaymentConversions({ pool: p2, appUrl: "x", fetchImpl: throwing, live: true }, payment.publicUuid)).resolves.toEqual({ meta: "failed", tiktok: "failed" });
  });

  it("skips unpaid, free, untracked, admin-locked and context-less payments", async () => {
    const f = okFetch();
    const run = (o: Parameters<typeof fakePool>[0]) => dispatchPaymentConversions({ pool: fakePool(o).pool, appUrl: "x", fetchImpl: f, live: true }, payment.publicUuid);
    expect(await run({ status: "processing" })).toEqual({});
    expect(await run({ amount: 0 })).toEqual({});
    expect(await run({ settings: null })).toEqual({});
    expect(await run({ settings: { is_enabled: 1, admin_disabled: 1, meta_pixel_id: "123456789012", meta_capi_token_enc: encryptSecret("META_SECRET_TOKEN_1234567890") } })).toEqual({});
    expect(await run({ context: null })).toEqual({ meta: "skipped", tiktok: "skipped" });
    expect(f).not.toHaveBeenCalled();
  });
});

describe("loadPublicEventTracking", () => {
  const pool = (row: Record<string, unknown> | null) =>
    ({ query: vi.fn(async () => [row ? [row] : []]) }) as unknown as Pool;
  const base = { is_enabled: 1, admin_disabled: 0, meta_pixel_id: "123456789012", ga4_measurement_id: null, tiktok_pixel_id: null, google_ads_conversion_id: null, google_ads_conversion_label: "lbl123" };

  it("IDs only; label dropped without an Ads ID", async () => {
    expect(await loadPublicEventTracking(pool(base), 1)).toEqual({
      metaPixelId: "123456789012",
      ga4MeasurementId: null,
      tiktokPixelId: null,
      googleAdsConversionId: null,
      googleAdsConversionLabel: null,
    });
  });

  it("null when off, locked, simulation, or the stored value is not a valid ID", async () => {
    expect(await loadPublicEventTracking(pool({ ...base, is_enabled: 0 }), 1)).toBeNull();
    expect(await loadPublicEventTracking(pool({ ...base, admin_disabled: 1 }), 1)).toBeNull();
    expect(await loadPublicEventTracking(pool(base), 1, { isSimulation: true })).toBeNull();
    expect(await loadPublicEventTracking(pool({ ...base, meta_pixel_id: "<script>" }), 1)).toBeNull();
  });
});

describe("loadPublicEventTracking resilience", () => {
  it("returns null (page still loads) when the lookup fails", async () => {
    const pool = { query: vi.fn(async () => { throw new Error("db down"); }) } as unknown as Pool;
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(loadPublicEventTracking(pool, 1)).resolves.toBeNull();
    spy.mockRestore();
  });
});
