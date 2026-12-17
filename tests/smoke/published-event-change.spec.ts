/**
 * @vitest-environment node
 *
 * HTTP smoke: editing a PUBLISHED event — change-impact preview, block rules (organizer 409,
 * admin force), audit rows, queued athlete notices, and the super-admin
 * "can edit published events" organizer flag. In-memory StaffPortalScenarioDb only.
 */
import { afterEach, describe, expect, it } from "vitest";
import request from "supertest";
import {
  mountStaffPortalScenario,
  setStaffPortalAuthBypass,
  teardownStaffPortalScenario,
  STAFF_SCENARIO,
} from "../helpers/staffPortalHarness";
import type { StaffPortalScenarioDb } from "../helpers/staffPortalScenarioDb";
import { getCapturedTestEmails } from "../../api/testHooks";

const EVENT = STAFF_SCENARIO.defaultEventId;
const CAT = 500;
const base = {
  title: "Test Event",
  location_city: "Ciudad de México",
  location_state: "CDMX",
  sport_type_id: STAFF_SCENARIO.sportTypeId,
  start_date: "2026-09-01T10:00:00.000Z",
  status: "published",
  visibility: "public",
  requires_waiver: false,
};

async function mountPublished(actor: "organizer" | "admin" = "organizer") {
  const ctx = await mountStaffPortalScenario(
    { events: [{ id: EVENT, status: "published", categories: [{ price_cents: 50000, is_active: 1 }] }] },
    { actor },
  );
  for (const o of ctx.db.organizers) o.can_edit_published_events = 1;
  addRegistrant(ctx.db, { id: 1, dob: "1990-05-10", gender: "female" });
  return ctx;
}

function addRegistrant(
  db: StaffPortalScenarioDb,
  r: { id: number; dob: string; gender: string; status?: "confirmed" | "pending_payment"; lang?: string },
) {
  db.changeRegistrants.push({
    id: r.id,
    event_id: EVENT,
    event_category_id: CAT,
    athlete_id: 7000 + r.id,
    status: r.status ?? "confirmed",
    registration_number: `TRB-${r.id}`,
    first_name: "Ana",
    last_name: `Atleta ${r.id}`,
    email: `ath${r.id}@test.local`,
    date_of_birth: r.dob,
    gender: r.gender,
    preferred_language: r.lang ?? "es",
  });
}

describe("HTTP smoke: published event changes", () => {
  afterEach(async () => {
    await teardownStaffPortalScenario();
  });

  it("preview: diff + affected registrants + notify default for a time change", async () => {
    const { app, db, authHeader } = await mountPublished();
    addRegistrant(db, { id: 2, dob: "1985-01-01", gender: "male", status: "pending_payment" });

    const res = await request(app)
      .post(`/api/organizer/events/${EVENT}/change-impact`)
      .set("Authorization", authHeader)
      .send({ event: { ...base, start_date: "2027-03-01T14:00:00.000Z" } });

    expect(res.status).toBe(200);
    expect(res.body.changes).toEqual([
      expect.objectContaining({ field: "start_date", old: "2026-09-01 10:00:00", new: "2027-03-01 14:00:00" }),
    ]);
    expect(res.body.affected).toMatchObject({ confirmed: 1, pending: 1, sample: ["Ana Atleta 1"] });
    expect(res.body.notify_default).toBe(true);
    expect(res.body.requires_confirmation).toBe(true);
    expect(res.body.blocked).toEqual([]);
  });

  it("organizer save with notify: stays published, audit row, one queued + sent email per registrant", async () => {
    const { app, db, authHeader } = await mountPublished();
    addRegistrant(db, { id: 3, dob: "1992-02-02", gender: "male", lang: "en" });

    const res = await request(app)
      .patch(`/api/organizer/events/${EVENT}`)
      .set("Authorization", authHeader)
      .send({ ...base, start_date: "2027-03-01T14:00:00.000Z", notify_athletes: true });

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.change_notice).toMatchObject({ notified: 2, sent: 2 });
    expect(db.getEvent(EVENT)?.status).toBe("published");
    const audit = db.auditLogs.find((a) => a.action === "event.published_updated");
    expect(audit?.actor_type).toBe("organizer_member");
    expect(audit?.metadata).toMatchObject({ notify_requested: true, notified_count: 2, forced: false });
    expect(db.notificationQueue.map((n) => n.status)).toEqual(["sent", "sent"]);
    const subjects = getCapturedTestEmails().map((e) => e.subject);
    expect(subjects).toContain("Aviso: cambios en Test Event");
    expect(subjects).toContain("Update: Test Event has changed");
  });

  it("double-submitted save (two identical requests at once) emails each registrant once", async () => {
    const { app, db, authHeader } = await mountPublished();
    addRegistrant(db, { id: 3, dob: "1992-02-02", gender: "male", lang: "en" });
    const send = () =>
      request(app)
        .patch(`/api/organizer/events/${EVENT}`)
        .set("Authorization", authHeader)
        .send({ ...base, start_date: "2027-03-01T14:00:00.000Z", notify_athletes: true });
    const [a, b] = await Promise.all([send(), send()]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    // Two audit rows may exist (two saves), but only one email per registrant.
    const perRegistration = new Map<string, number>();
    for (const n of db.notificationQueue) {
      const k = String(n.payload.registration_id);
      perRegistration.set(k, (perRegistration.get(k) ?? 0) + 1);
    }
    expect([...perRegistration.values()].every((c) => c === 1)).toBe(true);
    expect(perRegistration.size).toBe(2);
  });

  it("no notify: audit is still written and nothing is queued", async () => {
    const { app, db, authHeader } = await mountPublished();
    const res = await request(app)
      .patch(`/api/organizer/events/${EVENT}`)
      .set("Authorization", authHeader)
      .send({ ...base, title: "Renamed live" });
    expect(res.status).toBe(200);
    expect(db.auditLogs).toHaveLength(1);
    expect(db.notificationQueue).toHaveLength(0);
  });

  it("organizer: start in the past → 409 event_start_in_past, event untouched", async () => {
    const { app, db, authHeader } = await mountPublished();
    const res = await request(app)
      .patch(`/api/organizer/events/${EVENT}`)
      .set("Authorization", authHeader)
      .send({ ...base, start_date: "2026-01-01T10:00:00.000Z", force: true });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("event_start_in_past");
    expect(res.body.can_force).toBe(false);
    expect(String(db.getEvent(EVENT)?.start_date)).toContain("2026-09-01");
    expect(db.auditLogs).toHaveLength(0);
  });

  it("start before registration close → 409 event_start_before_registration_close", async () => {
    const { app, authHeader } = await mountPublished();
    const res = await request(app)
      .patch(`/api/organizer/events/${EVENT}`)
      .set("Authorization", authHeader)
      .send({
        ...base,
        start_date: "2027-03-01T14:00:00.000Z",
        registration_closes_at: "2027-03-05T00:00:00.000Z",
      });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("event_start_before_registration_close");
  });

  it("start date shift that ages a registrant out of max_age → 409 event_start_excludes_registrants", async () => {
    const { app, db, authHeader } = await mountPublished();
    db.categories[0].max_age = 35;
    db.changeRegistrants[0].date_of_birth = "1991-01-15"; // 35 on 2026-09-01, 36 on 2027-03-01
    const res = await request(app)
      .patch(`/api/organizer/events/${EVENT}`)
      .set("Authorization", authHeader)
      .send({ ...base, start_date: "2027-03-01T14:00:00.000Z" });
    expect(res.status).toBe(409);
    expect(res.body.blocked).toEqual([
      expect.objectContaining({ code: "event_start_excludes_registrants", count: 1 }),
    ]);
  });

  it("admin may force a blocked change; the override is audited", async () => {
    const { app, db, authHeader } = await mountPublished("admin");
    const blocked = await request(app)
      .patch(`/api/admin/events/${EVENT}`)
      .set("Authorization", authHeader)
      .send({ ...base, start_date: "2026-01-01T10:00:00.000Z" });
    expect(blocked.status).toBe(409);
    expect(blocked.body.can_force).toBe(true);

    const forced = await request(app)
      .patch(`/api/admin/events/${EVENT}`)
      .set("Authorization", authHeader)
      .send({ ...base, start_date: "2026-01-01T10:00:00.000Z", force: true });
    expect(forced.status).toBe(200);
    const audit = db.auditLogs.find((a) => a.action === "event.published_updated");
    expect(audit?.actor_type).toBe("admin");
    expect(audit?.metadata).toMatchObject({ forced: true });
    expect((audit?.metadata.forced_overrides as Array<{ code: string }>)[0].code).toBe("event_start_in_past");
  });

  it("category with confirmed registrants: delete / deactivate → 409 for organizers, admin force works", async () => {
    const org = await mountPublished();
    const del = await request(org.app)
      .delete(`/api/organizer/events/${EVENT}/categories/${CAT}`)
      .set("Authorization", org.authHeader);
    expect(del.status).toBe(409);
    expect(del.body.code).toBe("category_has_registrants");
    const deact = await request(org.app)
      .patch(`/api/organizer/events/${EVENT}/categories/${CAT}`)
      .set("Authorization", org.authHeader)
      .send({ is_active: false });
    expect(deact.status).toBe(409);
    await teardownStaffPortalScenario();

    const admin = await mountPublished("admin");
    const forced = await request(admin.app)
      .delete(`/api/admin/events/${EVENT}/categories/${CAT}?force=1`)
      .set("Authorization", admin.authHeader);
    expect(forced.status).toBe(200);
    expect(admin.db.auditLogs[0]).toMatchObject({
      action: "event_category.published_deleted",
      entity_type: "event_category",
      entity_id: CAT,
    });
  });

  it("category price change with sales → 409 category_price_has_sales", async () => {
    const { app, authHeader } = await mountPublished();
    const res = await request(app)
      .patch(`/api/organizer/events/${EVENT}/categories/${CAT}`)
      .set("Authorization", authHeader)
      .send({ price_cents: 60000 });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("category_price_has_sales");
  });

  it("tightening age/gender rules that exclude a registrant → 409; harmless tightening passes", async () => {
    const { app, db, authHeader } = await mountPublished();
    const bad = await request(app)
      .patch(`/api/organizer/events/${EVENT}/categories/${CAT}`)
      .set("Authorization", authHeader)
      .send({ gender_restriction: "male" });
    expect(bad.status).toBe(409);
    expect(bad.body.code).toBe("category_rules_exclude_registrants");

    const ok = await request(app)
      .patch(`/api/organizer/events/${EVENT}/categories/${CAT}`)
      .set("Authorization", authHeader)
      .send({ min_age: 18 });
    expect(ok.status).toBe(200);
    expect(db.auditLogs[db.auditLogs.length - 1]?.action).toBe("event_category.published_updated");
  });

  it("super-admin flag: plain admin gets 403, super admin toggles it (audited)", async () => {
    const { app, db, authHeader } = await mountStaffPortalScenario({}, { actor: "admin" });
    db.adminRole = "admin";
    const denied = await request(app)
      .patch(`/api/admin/organizers/${STAFF_SCENARIO.organizerId}`)
      .set("Authorization", authHeader)
      .send({ can_edit_published_events: true });
    expect(denied.status).toBe(403);
    expect(denied.body.code).toBe("super_admin_required");

    db.adminRole = "super_admin";
    await setStaffPortalAuthBypass({ actor: "admin", id: 1, email: "admin@test.local", jti: "x" });
    const ok = await request(app)
      .patch(`/api/admin/organizers/${STAFF_SCENARIO.organizerId}`)
      .set("Authorization", authHeader)
      .send({ can_edit_published_events: true });
    expect(ok.status).toBe(200);
    expect(ok.body.organizer.can_edit_published_events).toBe(1);
    expect(db.auditLogs[0]).toMatchObject({
      action: "organizer.can_edit_published_events",
      metadata: { old: 0, new: 1 },
    });
  });
});

describe("event changed email template", () => {
  it("renders a bilingual, mail-client-safe old → new card with folio, map and pass CTA", async () => {
    const { buildEventChangedEmail } = await import("../../api/index");
    for (const locale of ["es", "en"] as const) {
      const mail = buildEventChangedEmail({
        locale,
        firstName: "Ana",
        eventTitle: "Raíces del Sol",
        categoryName: "10K · Regular",
        registrationNumber: "RDS-0042",
        changes: [{ label: "Inicio", old: "sáb 14 feb 2027 · 07:00", new: "sáb 14 feb 2027 · 08:30" }],
        whenLine: "sáb 14 feb 2027 · 08:30",
        whereLine: "Parque del Jaguar, Tulum",
        mapUrl: "https://www.google.com/maps/search/?api=1&query=20.18,-87.44",
        passUrl: "https://triboosport.com/portal/registrations",
        eventUrl: "https://triboosport.com/events/raices",
        organizerName: "México Imparable",
        organizerEmail: "hola@example.com",
        organizerPhone: "+52 984 000 0000",
        appUrl: "https://triboosport.com",
      });
      expect(mail.html).toContain("line-through");
      expect(mail.html).toContain("RDS-0042");
      expect(mail.html).toContain("https://www.google.com/maps/search/");
      expect(mail.html).toContain("/portal/registrations");
      expect(mail.html).not.toMatch(/<svg|data:image/);
      expect(mail.text).toContain("RDS-0042");
      expect(mail.html).toContain(locale === "es" ? "Cambios en tu evento" : "Your event has changed");
      expect(mail.html).toContain(locale === "es" ? "Ver en el mapa" : "View on map");
      expect(mail.html).toContain(locale === "es" ? "Ver mi pase en Mi Triboo" : "View my pass in Mi Triboo");
    }
  });
});
