import { describe, expect, it } from "vitest";
import {
  dedupeBroadcastAudience,
  detectMarketingSignals,
  formatEventDateLabel,
  personalizeBroadcastHtml,
} from "@shared/eventBroadcastSend";
import {
  processBroadcast,
  signBroadcastUnsubscribeToken,
  verifyBroadcastUnsubscribeToken,
  type BroadcastBatchEmail,
  type EventBroadcastDeps,
} from "../../server/eventBroadcasts";

describe("event notices — helpers", () => {
  it("shows the race time in the EVENT time zone (11:00 UTC = 6:00 a.m. in Tulum)", () => {
    const label = formatEventDateLabel(new Date("2027-03-14T11:00:00Z"), "America/Cancun", "es");
    expect(label).toMatch(/14 de marzo de 2027/);
    expect(label).toMatch(/6:00/);
    expect(label).not.toMatch(/11:00/);
  });

  it("personalizes the first name (escaped, with fallback) and the unsubscribe link", () => {
    const html = '<p>Hola {{{contact.first_name|atleta}}}</p><a href="{{{RESEND_UNSUBSCRIBE_URL}}}">x</a>';
    expect(personalizeBroadcastHtml(html, { firstName: "Ana <b>", unsubscribeUrl: "https://t.co/u?t=a&b" })).toBe(
      '<p>Hola Ana &lt;b&gt;</p><a href="https://t.co/u?t=a&amp;b">x</a>',
    );
    expect(personalizeBroadcastHtml(html, { firstName: "  ", unsubscribeUrl: "u" })).toContain("Hola atleta");
  });

  it("one email per address and unsubscribed people left out", () => {
    const out = dedupeBroadcastAudience(
      [
        { email: "Ana@x.com", first_name: "Ana" },
        { email: "ana@x.com ", first_name: "Ana 2" },
        { email: "luis@x.com", first_name: "Luis" },
        { email: "bad", first_name: null },
        { email: "off@x.com", first_name: "Off" },
      ],
      ["OFF@x.com"],
    );
    expect(out.recipients.map((r) => r.email)).toEqual(["ana@x.com", "luis@x.com"]);
    expect(out.skippedUnsubscribed).toBe(1);
  });

  it("flags advertising wording, not normal race logistics", () => {
    expect(detectMarketingSignals("Usa el cupón RAICES y obtén 20% de descuento")).toContain("discount");
    expect(detectMarketingSignals("¡Inscríbete a la próxima! No te lo pierdas, últimos lugares")).toEqual(
      expect.arrayContaining(["urgency"]),
    );
    expect(detectMarketingSignals("Conoce nuestros próximos eventos")).toContain("otherEvents");
    expect(detectMarketingSignals("Gracias a nuestros patrocinadores")).toContain("sponsor");
    // Logistics: no warnings ("sale" = leaves, "compra" = purchase receipt).
    expect(
      detectMarketingSignals(
        "La salida sale a las 6:00 a.m. Trae tu comprobante de compra para la entrega de kits. Habrá estacionamiento.",
      ),
    ).toEqual([]);
  });

  it("unsubscribe tokens verify and reject tampering", () => {
    const token = signBroadcastUnsubscribeToken("s3cret", { organizerId: 9, email: "Ana@X.com", eventId: 4 });
    expect(verifyBroadcastUnsubscribeToken("s3cret", token)).toEqual({ organizerId: 9, email: "ana@x.com", eventId: 4 });
    expect(verifyBroadcastUnsubscribeToken("other", token)).toBeNull();
    const [body, sig] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ o: 10, e: "ana@x.com", v: 4 })).toString("base64url");
    expect(verifyBroadcastUnsubscribeToken("s3cret", `${forged}.${sig}`)).toBeNull();
    expect(verifyBroadcastUnsubscribeToken("s3cret", body)).toBeNull();
  });
});

/** Minimal in-memory stand-in for the SQL processBroadcast runs. */
function fakePool(recipientCount: number) {
  const broadcast: Record<string, unknown> = {
    id: 1,
    public_uuid: "uuid-1",
    event_id: 4,
    organizer_id: 9,
    status: "sending",
    subject: "Entrega de kits",
    from_display: "México Imparable via Triboo <eventos@triboosport.com>",
    reply_to: "org@x.com",
    rendered_html: "<p>Hola {{{contact.first_name|atleta}}}</p><a href=\"{{{RESEND_UNSUBSCRIBE_URL}}}\">baja</a>",
    send_attempts: 0,
    lock_until: null as null | number,
    sent_count: 0,
    failed_count: 0,
    error_message: null,
    sent_at: null,
  };
  const recipients = Array.from({ length: recipientCount }, (_, i) => ({
    id: i + 1,
    email: `r${i + 1}@x.com`,
    first_name: i === 0 ? null : `R${i + 1}`,
    status: "pending",
  }));
  const pool = {
    broadcast,
    recipients,
    async query(sql: string, params: unknown[] = []) {
      const q = sql.replace(/\s+/g, " ").trim();
      if (q.startsWith("UPDATE event_broadcasts SET lock_until = DATE_ADD")) {
        if (broadcast.lock_until && (broadcast.lock_until as number) > Date.now()) return [{ affectedRows: 0 }];
        broadcast.lock_until = Date.now() + 45_000;
        return [{ affectedRows: 1 }];
      }
      if (q.startsWith("UPDATE event_broadcasts SET lock_until = NULL")) {
        broadcast.lock_until = null;
        return [{ affectedRows: 1 }];
      }
      if (q.startsWith("SELECT * FROM event_broadcasts")) return [[{ ...broadcast }]];
      if (q.startsWith("SELECT status FROM event_broadcasts")) return [[{ status: broadcast.status }]];
      if (q.startsWith("SELECT send_attempts")) return [[{ send_attempts: broadcast.send_attempts }]];
      if (q.startsWith("SELECT id, email, first_name FROM event_broadcast_recipients")) {
        return [recipients.filter((r) => r.status === "pending").slice(0, 100)];
      }
      if (q.startsWith("UPDATE event_broadcast_recipients SET status = 'sent'")) {
        for (const id of params as number[]) recipients.find((r) => r.id === id)!.status = "sent";
        return [{ affectedRows: params.length }];
      }
      if (q.startsWith("UPDATE event_broadcast_recipients SET status = 'failed'")) {
        for (const id of (params as number[]).slice(1)) recipients.find((r) => r.id === id)!.status = "failed";
        return [{ affectedRows: params.length - 1 }];
      }
      if (q.startsWith("UPDATE event_broadcasts SET send_attempts = 0, error_message = NULL")) {
        broadcast.send_attempts = 0;
        broadcast.error_message = null;
        return [{}];
      }
      if (q.startsWith("UPDATE event_broadcasts SET send_attempts = ?, error_message = ?")) {
        broadcast.send_attempts = params[0];
        broadcast.error_message = params[1];
        return [{}];
      }
      if (q.startsWith("UPDATE event_broadcasts SET send_attempts = 0 WHERE")) {
        broadcast.send_attempts = 0;
        return [{}];
      }
      if (q.startsWith("SELECT SUM(status = 'sent')")) {
        const count = (s: string) => recipients.filter((r) => r.status === s).length;
        return [[{ sent: count("sent"), failed: count("failed"), pending: count("pending") }]];
      }
      if (q.startsWith("UPDATE event_broadcasts SET sent_count = ?, failed_count = ?")) {
        broadcast.sent_count = params[0];
        broadcast.failed_count = params[1];
        return [{}];
      }
      if (q.startsWith("UPDATE event_broadcasts SET status = ?, sent_at")) {
        broadcast.status = params[0];
        return [{}];
      }
      throw new Error(`unexpected SQL in test: ${q.slice(0, 90)}`);
    },
  };
  return pool;
}

function depsWith(pool: ReturnType<typeof fakePool>, sendBatch: EventBroadcastDeps["sendBatch"]): EventBroadcastDeps {
  return {
    pool: pool as never,
    requireOrganizer: (() => undefined) as never,
    requireAdmin: (() => undefined) as never,
    sendBatch,
    fromEmail: "eventos@triboosport.com",
    appUrl: "https://www.triboosport.com",
    unsubscribeSecret: "s3cret",
    newPublicUuid: () => "x",
    normalizeLocale: () => "es",
    batchPauseMs: 0,
  };
}

describe("event notices — batch sending", () => {
  it("sends 250 runners in 3 batches with distinct idempotency keys, personalized, with reply-to and one-click unsubscribe", async () => {
    const pool = fakePool(250);
    const calls: Array<{ emails: BroadcastBatchEmail[]; key: string }> = [];
    const out = await processBroadcast(
      depsWith(pool, async (emails, { idempotencyKey }) => {
        calls.push({ emails, key: idempotencyKey });
        return { ok: true };
      }),
      1,
    );
    expect(out).toEqual({ status: "sent", pending: 0 });
    expect(calls.map((c) => c.emails.length)).toEqual([100, 100, 50]);
    expect(new Set(calls.map((c) => c.key)).size).toBe(3);
    const first = calls[0].emails[0];
    expect(first.replyTo).toBe("org@x.com");
    expect(first.from).toContain("eventos@triboosport.com");
    expect(first.html).toContain("Hola atleta"); // no first name → fallback
    expect(calls[0].emails[1].html).toContain("Hola R2");
    expect(first.headers?.["List-Unsubscribe"]).toMatch(/^<https:\/\/www\.triboosport\.com\/api\/public\/event-notices\/unsubscribe\?t=/);
    expect(first.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(first.html).not.toContain("RESEND_UNSUBSCRIBE_URL");
    expect(pool.broadcast.sent_count).toBe(250);
  });

  it("a failed batch is retried later with the SAME key (provider dedupes), never re-sent as new", async () => {
    const pool = fakePool(150);
    const keys: string[] = [];
    let failNext = true;
    const deps = depsWith(pool, async (_emails, { idempotencyKey }) => {
      keys.push(idempotencyKey);
      if (failNext) {
        failNext = false;
        return { ok: false, error: "rate limited" };
      }
      return { ok: true };
    });
    const first = await processBroadcast(deps, 1);
    expect(first).toEqual({ status: "sending", pending: 150 });
    expect(pool.broadcast.error_message).toBe("rate limited");
    const second = await processBroadcast(deps, 1);
    expect(second).toEqual({ status: "sent", pending: 0 });
    expect(keys[0]).toBe(keys[1]); // same chunk, same key
  });

  it("two workers at once: only one sends (lock)", async () => {
    const pool = fakePool(10);
    let sends = 0;
    const deps = depsWith(pool, async () => {
      sends += 1;
      await new Promise((r) => setTimeout(r, 20));
      return { ok: true };
    });
    await Promise.all([processBroadcast(deps, 1), processBroadcast(deps, 1)]);
    expect(sends).toBe(1);
    expect(pool.broadcast.status).toBe("sent");
  });

  it("after repeated failures one batch is marked failed and the rest keeps going", async () => {
    const pool = fakePool(120);
    const deps = depsWith(pool, async (emails) => (emails[0].to === "r1@x.com" ? { ok: false, error: "invalid" } : { ok: true }));
    for (let i = 0; i < 6; i++) await processBroadcast(deps, 1);
    const out = await processBroadcast(deps, 1);
    expect(out.status).toBe("sent");
    expect(pool.broadcast.failed_count).toBe(100);
    expect(pool.broadcast.sent_count).toBe(20);
  });
});
