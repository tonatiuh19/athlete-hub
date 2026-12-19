/**
 */
import { describe, it, expect, afterEach } from "vitest";
import request from "supertest";
import { seeds } from "../tests/helpers/scenarioDb";
import { getCapturedTestEmails } from "./testHooks";
import {
  mountRegistrationScenario,
  setRegistrationScenarioAuth,
  teardownHttpScenario,
  SCENARIO,
  TEST_AUTH,
} from "../tests/helpers/httpHarness";

const guestLine = {
  lineId: "guest-1",
  participantType: "guest" as const,
  categoryId: SCENARIO.categoryId,
  fieldValues: {},
  guest: {
    firstName: "Family",
    lastName: "Guest",
    email: "family-guest@test.local",
    dateOfBirth: "1992-06-01",
    gender: "female",
  },
};

describe("HTTP smoke: group registration checkout & claim", () => {
  afterEach(async () => {
    await teardownHttpScenario();
  });

  it("rejects group checkout without idempotencyKey", async () => {
    const { app, authHeader } = await mountRegistrationScenario(seeds.groupFreeOpen());

    const res = await request(app)
      .post(`/api/events/${SCENARIO.slug}/register/checkout`)
      .set("Authorization", authHeader)
      .send({
        lineItems: [{ lineId: "self", participantType: "self", categoryId: SCENARIO.categoryId, fieldValues: {} }],
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/idempotencyKey/i);
  });

  it("rejects duplicate participant emails in one order", async () => {
    const { app, authHeader } = await mountRegistrationScenario(seeds.groupFreeOpen());

    const res = await request(app)
      .post(`/api/events/${SCENARIO.slug}/register/checkout`)
      .set("Authorization", authHeader)
      .send({
        idempotencyKey: "grp-dup-email",
        lineItems: [
          {
            lineId: "g1",
            participantType: "guest",
            categoryId: SCENARIO.categoryId,
            fieldValues: {},
            guest: {
              firstName: "A",
              lastName: "One",
              email: "dup@test.local",
              dateOfBirth: "1990-01-01",
              gender: "male",
            },
          },
          {
            lineId: "g2",
            participantType: "guest",
            categoryId: SCENARIO.categoryId,
            fieldValues: {},
            guest: {
              firstName: "B",
              lastName: "Two",
              email: "dup@test.local",
              dateOfBirth: "1991-01-01",
              gender: "female",
            },
          },
        ],
      });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe("duplicate_participant");
  });

  it.each([
    ["missing", ""],
    ["legacy prefer_not_to_say", "prefer_not_to_say"],
    ["legacy other", "other"],
  ])("rejects a guest without male/female gender (%s)", async (_label, gender) => {
    const { app, authHeader } = await mountRegistrationScenario(seeds.groupFreeOpen());

    const res = await request(app)
      .post(`/api/events/${SCENARIO.slug}/register/checkout`)
      .set("Authorization", authHeader)
      .send({
        idempotencyKey: `grp-guest-gender-${gender || "empty"}`,
        lineItems: [
          {
            lineId: "g1",
            participantType: "guest",
            categoryId: SCENARIO.categoryId,
            fieldValues: {},
            guest: {
              firstName: "Ana",
              lastName: "Prueba",
              email: "ana.gender@test.local",
              dateOfBirth: "1995-05-10",
              gender,
            },
          },
        ],
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/gender/i);
  });

  it("rejects orders above max_registrations_per_order", async () => {
    const { app, authHeader } = await mountRegistrationScenario(seeds.groupFreeMaxTwo());

    const res = await request(app)
      .post(`/api/events/${SCENARIO.slug}/register/checkout`)
      .set("Authorization", authHeader)
      .send({
        idempotencyKey: "grp-over-limit",
        lineItems: [
          {
            lineId: "g1",
            participantType: "guest",
            categoryId: SCENARIO.categoryId,
            fieldValues: {},
            guest: {
              firstName: "A",
              lastName: "One",
              email: "a1@test.local",
              dateOfBirth: "1990-01-01",
              gender: "male",
            },
          },
          {
            lineId: "g2",
            participantType: "guest",
            categoryId: SCENARIO.categoryId,
            fieldValues: {},
            guest: {
              firstName: "B",
              lastName: "Two",
              email: "b1@test.local",
              dateOfBirth: "1991-01-01",
              gender: "female",
            },
          },
          {
            lineId: "g3",
            participantType: "guest",
            categoryId: SCENARIO.categoryId,
            fieldValues: {},
            guest: {
              firstName: "C",
              lastName: "Three",
              email: "c1@test.local",
              dateOfBirth: "1992-01-01",
              gender: "male",
            },
          },
        ],
      });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe("order_limit_exceeded");
  });

  it("completes free self + guest checkout and confirm with order payload", async () => {
    const { app, authHeader, db } = await mountRegistrationScenario(seeds.groupFreeOpen());

    const checkout = await request(app)
      .post(`/api/events/${SCENARIO.slug}/register/checkout`)
      .set("Authorization", authHeader)
      .send({
        idempotencyKey: "grp-free-001",
        lineItems: [
          { lineId: "self", participantType: "self", categoryId: SCENARIO.categoryId, fieldValues: {} },
          guestLine,
        ],
      });

    expect(checkout.status).toBe(200);
    expect(checkout.body.orderMode).toBe("group");
    expect(checkout.body.itemCount).toBe(2);
    expect(checkout.body.amountCents).toBe(0);

    const confirm = await request(app)
      .post(`/api/events/${SCENARIO.slug}/register/confirm`)
      .set("Authorization", authHeader)
      .send({ paymentPublicUuid: checkout.body.paymentPublicUuid });

    expect(confirm.status).toBe(200);
    expect(confirm.body.success).toBe(true);
    expect(confirm.body.order).toBeTruthy();
    expect(confirm.body.order.itemCount).toBe(2);
    expect(confirm.body.order.registrations).toHaveLength(2);

    const guestReg = confirm.body.order.registrations.find(
      (r: { participant_email?: string }) => r.participant_email === guestLine.guest.email,
    );
    expect(guestReg?.guest_claim_token).toBeTruthy();
    expect(db.registrations.filter((r) => r.status === "confirmed")).toHaveLength(2);
  });

  it("a paid checkout ID is spent: reusing it for ANOTHER group answers 409 and creates no second order", async () => {
    // Prod incident: the buyer started a 2nd group (same amount) without reloading; the server
    // revived the paid payment row with the new people and confirmed them with no new charge.
    const { app, authHeader, db } = await mountRegistrationScenario(seeds.groupFreeOpen());
    const key = "grp-spent-001";
    const first = await request(app)
      .post(`/api/events/${SCENARIO.slug}/register/checkout`)
      .set("Authorization", authHeader)
      .send({ idempotencyKey: key, lineItems: [guestLine] });
    expect(first.status).toBe(200);
    const confirm = await request(app)
      .post(`/api/events/${SCENARIO.slug}/register/confirm`)
      .set("Authorization", authHeader)
      .send({ paymentPublicUuid: first.body.paymentPublicUuid });
    expect(confirm.body.success).toBe(true);
    const paid = db.payments.find((p) => p.public_uuid === first.body.paymentPublicUuid)!;
    const paidMeta = JSON.stringify(paid.metadata_json);
    const confirmedBefore = db.registrations.filter((r) => r.status === "confirmed").length;

    const second = await request(app)
      .post(`/api/events/${SCENARIO.slug}/register/checkout`)
      .set("Authorization", authHeader)
      .send({
        idempotencyKey: key,
        lineItems: [
          { ...guestLine, lineId: "guest-2", guest: { ...guestLine.guest, firstName: "Otra", email: "otra@test.local" } },
        ],
      });
    expect(second.status).toBe(409);
    expect(second.body.code).toBe("checkout_already_paid");
    // The paid row is untouched and nobody new is confirmed.
    expect(paid.status).toBe("succeeded");
    expect(JSON.stringify(paid.metadata_json)).toBe(paidMeta);
    expect(db.registrations.filter((r) => r.status === "confirmed")).toHaveLength(confirmedBefore);

    // A fresh ID (what the wizard retries with) works normally.
    const fresh = await request(app)
      .post(`/api/events/${SCENARIO.slug}/register/checkout`)
      .set("Authorization", authHeader)
      .send({
        idempotencyKey: "grp-spent-002",
        lineItems: [
          { ...guestLine, lineId: "guest-2", guest: { ...guestLine.guest, firstName: "Otra", email: "otra@test.local" } },
        ],
      });
    expect(fresh.status).toBe(200);
    expect(fresh.body.paymentPublicUuid).not.toBe(first.body.paymentPublicUuid);
  });

  it("finalize never creates a second order on a payment that already paid one (and never refunds it)", async () => {
    const { app, authHeader, db } = await mountRegistrationScenario(seeds.groupFreeOpen());
    const first = await request(app)
      .post(`/api/events/${SCENARIO.slug}/register/checkout`)
      .set("Authorization", authHeader)
      .send({ idempotencyKey: "grp-reuse-fin", lineItems: [guestLine] });
    const ok = await request(app)
      .post(`/api/events/${SCENARIO.slug}/register/confirm`)
      .set("Authorization", authHeader)
      .send({ paymentPublicUuid: first.body.paymentPublicUuid });
    expect(ok.body.success).toBe(true);
    const ordersBefore = db.registrationOrders.length;
    const confirmedBefore = db.registrations.filter((r) => r.status === "confirmed").length;

    // Simulate the old bug's end state: the paid row re-pointed at a NEW group and reopened.
    const paid = db.payments.find((p) => p.public_uuid === first.body.paymentPublicUuid)!;
    const meta = typeof paid.metadata_json === "string" ? JSON.parse(paid.metadata_json) : { ...paid.metadata_json };
    meta.orderPublicUuid = "00000000-0000-4000-8000-00000000beef";
    meta.lineItems = meta.lineItems.map((li: Record<string, unknown>) => ({
      ...li,
      lineId: "guest-x",
      guest: { ...(li.guest as object), email: "second-group@test.local" },
    }));
    paid.metadata_json = JSON.stringify(meta);
    paid.status = "pending";

    const again = await request(app)
      .post(`/api/events/${SCENARIO.slug}/register/confirm`)
      .set("Authorization", authHeader)
      .send({ paymentPublicUuid: first.body.paymentPublicUuid });
    expect(again.body.success).not.toBe(true);
    expect(db.registrationOrders).toHaveLength(ordersBefore);
    expect(db.registrations.filter((r) => r.status === "confirmed")).toHaveLength(confirmedBefore);
    expect(paid.status).not.toBe("refunded");
  });

  it("claim-guest returns 403 on email mismatch", async () => {
    const { app, authHeader } = await mountRegistrationScenario(seeds.groupFreeOpen());

    const checkout = await request(app)
      .post(`/api/events/${SCENARIO.slug}/register/checkout`)
      .set("Authorization", authHeader)
      .send({
        idempotencyKey: "grp-claim-mismatch",
        lineItems: [guestLine],
      });
    expect(checkout.status).toBe(200);

    const confirm = await request(app)
      .post(`/api/events/${SCENARIO.slug}/register/confirm`)
      .set("Authorization", authHeader)
      .send({ paymentPublicUuid: checkout.body.paymentPublicUuid });
    expect(confirm.status).toBe(200);

    const claimToken = confirm.body.order.registrations[0].guest_claim_token as string;

    const res = await request(app)
      .post("/api/athlete/registrations/claim-guest")
      .set("Authorization", authHeader)
      .send({ claimToken });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe("email_mismatch");
  });

  it("claim-guest reassigns registration when emails match", async () => {
    const { app, authHeader, db } = await mountRegistrationScenario(seeds.groupFreeOpen());

    const checkout = await request(app)
      .post(`/api/events/${SCENARIO.slug}/register/checkout`)
      .set("Authorization", authHeader)
      .send({
        idempotencyKey: "grp-claim-ok",
        lineItems: [guestLine],
      });
    expect(checkout.status).toBe(200);

    const confirm = await request(app)
      .post(`/api/events/${SCENARIO.slug}/register/confirm`)
      .set("Authorization", authHeader)
      .send({ paymentPublicUuid: checkout.body.paymentPublicUuid });
    expect(confirm.status).toBe(200);

    const guestRegBefore = db.registrations.find((r) => r.guest_claim_token);
    expect(guestRegBefore).toBeTruthy();
    const guestAthleteId = guestRegBefore!.athlete_id;
    const claimToken = String(guestRegBefore!.guest_claim_token);

    await setRegistrationScenarioAuth({
      ...TEST_AUTH,
      id: guestAthleteId,
      email: guestLine.guest.email,
    });

    const res = await request(app)
      .post("/api/athlete/registrations/claim-guest")
      .set("Authorization", authHeader)
      .send({ claimToken });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.registration.public_uuid).toBe(guestRegBefore!.public_uuid);
    expect(guestRegBefore!.guest_claim_token).toBeNull();
    expect(guestRegBefore!.athlete_id).toBe(guestAthleteId);
  });

  it("claim-guest returns 404 for unknown token", async () => {
    const { app, authHeader } = await mountRegistrationScenario(seeds.groupFreeOpen());

    const res = await request(app)
      .post("/api/athlete/registrations/claim-guest")
      .set("Authorization", authHeader)
      .send({ claimToken: "00000000-0000-4000-8000-000000000099" });

    expect(res.status).toBe(404);
    expect(res.body.code).toBe("claim_not_found");
  });

  it("rejects group checkout when required Campos extra are missing", async () => {
    const { app, authHeader } = await mountRegistrationScenario(
      seeds.withRequiredRegistrationField(),
    );

    const res = await request(app)
      .post(`/api/events/${SCENARIO.slug}/register/checkout`)
      .set("Authorization", authHeader)
      .send({
        idempotencyKey: "grp-fields-missing",
        lineItems: [
          {
            lineId: "self",
            participantType: "self",
            categoryId: SCENARIO.categoryId,
            fieldValues: {},
          },
        ],
      });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe("registration_fields_invalid");
    expect(res.body.error).toMatch(/Emergency contact/i);
  });

  it("accepts group checkout when required Campos extra are provided per line", async () => {
    const { app, authHeader, db } = await mountRegistrationScenario(
      seeds.withRequiredRegistrationField(),
    );

    const res = await request(app)
      .post(`/api/events/${SCENARIO.slug}/register/checkout`)
      .set("Authorization", authHeader)
      .send({
        idempotencyKey: "grp-fields-ok",
        lineItems: [
          {
            lineId: "self",
            participantType: "self",
            categoryId: SCENARIO.categoryId,
            fieldValues: { emergency_contact: "Ana +521555" },
          },
          {
            ...guestLine,
            fieldValues: { emergency_contact: "Luis +521666" },
          },
        ],
      });

    expect(res.status).toBe(200);
    expect(res.body.orderMode).toBe("group");
    expect(res.body.itemCount).toBe(2);

    const confirm = await request(app)
      .post(`/api/events/${SCENARIO.slug}/register/confirm`)
      .set("Authorization", authHeader)
      .send({ paymentPublicUuid: res.body.paymentPublicUuid });

    expect(confirm.status).toBe(200);
    expect(confirm.body.success).toBe(true);
    expect(db.fieldValues.length).toBeGreaterThanOrEqual(2);
  });

  it("age/gender-restricted categories accept eligible guests when start_date is a Date row", async () => {
    const { app, authHeader } = await mountRegistrationScenario({
      ...seeds.groupFreeOpen(),
      event: { start_date: new Date("2030-12-12T13:00:00Z") },
      category: { price_cents: 0, capacity: 100, min_age: 14, max_age: 80, gender_restriction: "female" },
    });

    const checkout = await request(app)
      .post(`/api/events/${SCENARIO.slug}/register/checkout`)
      .set("Authorization", authHeader)
      .send({ idempotencyKey: "grp-date-row-eligible", lineItems: [guestLine] });

    expect(checkout.status).toBe(200);
  });

  it("still rejects an under-age guest for an age-restricted category with a Date start_date", async () => {
    const { app, authHeader } = await mountRegistrationScenario({
      ...seeds.groupFreeOpen(),
      event: { start_date: new Date("2030-12-12T13:00:00Z") },
      category: { price_cents: 0, capacity: 100, min_age: 18, max_age: 80 },
    });

    const checkout = await request(app)
      .post(`/api/events/${SCENARIO.slug}/register/checkout`)
      .set("Authorization", authHeader)
      .send({
        idempotencyKey: "grp-date-row-underage",
        lineItems: [
          {
            ...guestLine,
            guest: { ...guestLine.guest, dateOfBirth: "2020-01-15" },
            guardianRelationship: "Parent",
          },
        ],
      });

    expect(checkout.status).toBe(403);
    expect(checkout.body.code).toBe("participant_not_eligible");
    expect(checkout.body.participant).toBe("Family Guest");
  });

  it.each([
    [true, "waitlist_available"],
    [false, "category_sold_out"],
  ])("sold-out category (waitlist=%s) returns 409 %s with the category name", async (waitlist, code) => {
    const { app, authHeader } = await mountRegistrationScenario({
      ...seeds.groupFreeOpen(),
      category: { price_cents: 0, capacity: 1, waitlist_enabled: waitlist, name: "Cupo QA" },
      confirmedRegistrationCount: 1,
    });

    const checkout = await request(app)
      .post(`/api/events/${SCENARIO.slug}/register/checkout`)
      .set("Authorization", authHeader)
      .send({ idempotencyKey: `grp-sold-out-${code}`, lineItems: [guestLine] });

    expect(checkout.status).toBe(409);
    expect(checkout.body.code).toBe(code);
    expect(checkout.body.category).toBe("Cupo QA");
  });

  it("rejects a guest with a malformed email", async () => {
    const { app, authHeader } = await mountRegistrationScenario(seeds.groupFreeOpen());
    const res = await request(app)
      .post(`/api/events/${SCENARIO.slug}/register/checkout`)
      .set("Authorization", authHeader)
      .send({
        idempotencyKey: "grp-bad-email",
        lineItems: [{ ...guestLine, guest: { ...guestLine.guest, email: "sin-arroba" } }],
      });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("invalid_participant_email");
  });

  it("minor guest gets no claim token (managed by purchaser)", async () => {
    const { app, authHeader } = await mountRegistrationScenario(seeds.groupFreeOpen());

    const minorLine = {
      ...guestLine,
      lineId: "minor-1",
      guest: {
        ...guestLine.guest,
        firstName: "Kid",
        lastName: "Runner",
        email: "kid-guest@test.local",
        dateOfBirth: "2015-01-15",
      },
      guardianRelationship: "Parent",
    };

    const checkout = await request(app)
      .post(`/api/events/${SCENARIO.slug}/register/checkout`)
      .set("Authorization", authHeader)
      .send({
        idempotencyKey: "grp-minor-managed",
        lineItems: [
          {
            lineId: "self",
            participantType: "self",
            categoryId: SCENARIO.categoryId,
            fieldValues: {},
          },
          minorLine,
        ],
      });
    expect(checkout.status).toBe(200);

    const confirm = await request(app)
      .post(`/api/events/${SCENARIO.slug}/register/confirm`)
      .set("Authorization", authHeader)
      .send({ paymentPublicUuid: checkout.body.paymentPublicUuid });

    expect(confirm.status).toBe(200);
    const kid = confirm.body.order.registrations.find(
      (r: { participant_email?: string }) => r.participant_email === "kid-guest@test.local",
    );
    expect(kid).toBeTruthy();
    expect(kid.guest_claim_token).toBeFalsy();
    expect(kid.is_managed_participant).toBe(true);
    expect(kid.wallet_held_by_purchaser).toBe(true);
  });

  it("managedByPurchaser adult guest skips claim token", async () => {
    const { app, authHeader } = await mountRegistrationScenario(seeds.groupFreeOpen());

    const checkout = await request(app)
      .post(`/api/events/${SCENARIO.slug}/register/checkout`)
      .set("Authorization", authHeader)
      .send({
        idempotencyKey: "grp-force-managed",
        lineItems: [
          {
            ...guestLine,
            managedByPurchaser: true,
            guardianRelationship: "Guardian",
          },
        ],
      });
    expect(checkout.status).toBe(200);

    const confirm = await request(app)
      .post(`/api/events/${SCENARIO.slug}/register/confirm`)
      .set("Authorization", authHeader)
      .send({ paymentPublicUuid: checkout.body.paymentPublicUuid });

    expect(confirm.status).toBe(200);
    const guest = confirm.body.order.registrations[0];
    expect(guest.guest_claim_token).toBeFalsy();
    expect(guest.is_managed_participant).toBe(true);
    expect(guest.wallet_held_by_purchaser).toBe(true);
  });
  describe("runner identity (buyer's / another person's email)", () => {
    const misael = {
      lineId: "misael",
      participantType: "guest" as const,
      categoryId: SCENARIO.categoryId,
      fieldValues: {},
      guest: {
        firstName: "MISAEL",
        lastName: "SANTIZ LOPEZ",
        email: "athlete@test.local", // the buyer's own email (REG-2626267-00021)
        dateOfBirth: "1968-12-02",
        gender: "male",
      },
    };
    const checkout = (app: unknown, authHeader: string, key: string, lineItems: unknown[]) =>
      request(app as Parameters<typeof request>[0])
        .post(`/api/events/${SCENARIO.slug}/register/checkout`)
        .set("Authorization", authHeader)
        .send({ idempotencyKey: key, lineItems });

    it("blocks the buyer's own email for another runner (409 + code + lineId), creates nothing", async () => {
      const { app, db, authHeader } = await mountRegistrationScenario(seeds.groupFreeOpen());
      const before = db.extraAthletes.size;
      const res = await checkout(app, authHeader, "ident-buyer-email", [misael]);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe("guest_email_is_purchaser");
      expect(res.body.lineId).toBe("misael");
      expect(res.body.participant).toBe("MISAEL SANTIZ LOPEZ");
      expect(db.extraAthletes.size).toBe(before);
      expect(db.registrations).toHaveLength(0);
    });

    it("buyer's email + 'I manage this registration' → separate managed runner, buyer holds QR, no mail to the internal address", async () => {
      const { app, db, authHeader } = await mountRegistrationScenario(seeds.groupFreeOpen());
      const res = await checkout(app, authHeader, "ident-buyer-managed", [
        { ...misael, managedByPurchaser: true },
      ]);
      expect(res.status).toBe(200);
      const confirm = await request(app)
        .post(`/api/events/${SCENARIO.slug}/register/confirm`)
        .set("Authorization", authHeader)
        .send({ paymentPublicUuid: res.body.paymentPublicUuid });
      expect(confirm.status).toBe(200);
      const [reg] = db.registrations;
      expect(reg.athlete_id).not.toBe(SCENARIO.athleteId);
      expect(reg.guest_claim_token ?? null).toBeNull();
      const runner = db.extraAthletes.get(reg.athlete_id)!;
      expect(runner.email).toMatch(/^runner\+[0-9a-f-]+@managed\.triboosport\.invalid$/);
      expect(runner.first_name).toBe("MISAEL");
      const out = confirm.body.order.registrations[0];
      expect(out.is_managed_participant).toBe(true);
      expect(out.wallet_held_by_purchaser).toBe(true);
      expect(getCapturedTestEmails().some((e) => /managed\.triboosport\.invalid/.test(e.to))).toBe(false);
    });

    it("blocks an email that belongs to another person's account", async () => {
      const seed = seeds.groupFreeOpen();
      seed.extraAthletes = [
        ...(seed.extraAthletes ?? []),
        { id: 9001, email: "claudia@test.local", first_name: "Claudia", last_name: "Ruiz" },
      ];
      const { app, authHeader } = await mountRegistrationScenario(seed);
      const res = await checkout(app, authHeader, "ident-other", [
        { ...misael, guest: { ...misael.guest, email: "claudia@test.local" } },
      ]);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe("guest_email_belongs_to_other_person");
      expect(res.body.lineId).toBe("misael");
    });

    it("links the runner's own existing account (same name + birth date)", async () => {
      const seed = seeds.groupFreeOpen();
      seed.extraAthletes = [
        ...(seed.extraAthletes ?? []),
        { id: 9002, email: "misael@test.local", first_name: "Misael santiz Lopez", last_name: "Santiz" },
      ];
      const { app, db, authHeader } = await mountRegistrationScenario(seed);
      db.athleteProfiles.set(9002, { date_of_birth: "1968-12-02", gender: "male" });
      const res = await checkout(app, authHeader, "ident-own", [
        { ...misael, guest: { ...misael.guest, email: "misael@test.local" } },
      ]);
      expect(res.status).toBe(200);
      const confirm = await request(app)
        .post(`/api/events/${SCENARIO.slug}/register/confirm`)
        .set("Authorization", authHeader)
        .send({ paymentPublicUuid: res.body.paymentPublicUuid });
      expect(confirm.status).toBe(200);
      expect(db.registrations[0].athlete_id).toBe(9002);
    });

    it("a runner with no email needs 'I manage this registration'; minors don't", async () => {
      const { app, authHeader } = await mountRegistrationScenario(seeds.groupFreeOpen());
      const noEmail = { ...misael, guest: { ...misael.guest, email: "" } };
      const blocked = await checkout(app, authHeader, "ident-no-email", [noEmail]);
      expect(blocked.status).toBe(400);
      expect(blocked.body.code).toBe("guest_email_required");

      const kid = await checkout(app, authHeader, "ident-kid-no-email", [
        {
          ...noEmail,
          lineId: "kid",
          guest: { ...noEmail.guest, firstName: "Kid", lastName: "Runner", dateOfBirth: "2015-01-15" },
          guardianRelationship: "Parent",
        },
      ]);
      expect(kid.status).toBe(200);
    });

    it("a minor typed with the parent's (buyer's) email gets their own managed profile", async () => {
      const { app, db, authHeader } = await mountRegistrationScenario(seeds.groupFreeOpen());
      const res = await checkout(app, authHeader, "ident-kid-parent-email", [
        { lineId: "self", participantType: "self", categoryId: SCENARIO.categoryId, fieldValues: {} },
        {
          ...misael,
          lineId: "kid",
          guest: { ...misael.guest, firstName: "Kid", lastName: "Runner", dateOfBirth: "2015-01-15" },
          guardianRelationship: "Parent",
        },
      ]);
      expect(res.status).toBe(200);
      const confirm = await request(app)
        .post(`/api/events/${SCENARIO.slug}/register/confirm`)
        .set("Authorization", authHeader)
        .send({ paymentPublicUuid: res.body.paymentPublicUuid });
      expect(confirm.status).toBe(200);
      const ids = db.registrations.map((r) => r.athlete_id);
      expect(ids).toContain(SCENARIO.athleteId);
      expect(new Set(ids).size).toBe(2);
      expect(db.registrations.every((r) => !r.guest_claim_token)).toBe(true);
    });

    it("the same typed email on two runners is reported as a duplicate", async () => {
      const { app, authHeader } = await mountRegistrationScenario(seeds.groupFreeOpen());
      const res = await checkout(app, authHeader, "ident-dup", [
        { ...misael, lineId: "a", guest: { ...misael.guest, email: "same@test.local" } },
        {
          ...misael,
          lineId: "b",
          guest: { ...misael.guest, firstName: "Ana", email: "SAME@test.local " },
        },
      ]);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe("duplicate_participant");
      expect(res.body.lineId).toBe("b");
    });
  });
});
