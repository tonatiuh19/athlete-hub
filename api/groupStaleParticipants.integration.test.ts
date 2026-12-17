import { afterEach, describe, expect, it } from "vitest";
import request from "supertest";
import { seeds } from "../tests/helpers/scenarioDb";
import { mountRegistrationScenario, teardownHttpScenario, SCENARIO } from "../tests/helpers/httpHarness";

const guest = (first: string, email: string) => ({
  lineId: "guest-1",
  participantType: "guest" as const,
  categoryId: SCENARIO.categoryId,
  fieldValues: {},
  guest: { firstName: first, lastName: "Edit", email, dateOfBirth: "1992-06-01", gender: "female" },
});

describe("group checkout: editing participants before paying (same checkout ID, same amount)", () => {
  afterEach(async () => {
    await teardownHttpScenario();
  });

  it("registers the participants of the LAST checkout call, not the first", async () => {
    const { app, authHeader, db } = await mountRegistrationScenario(seeds.groupFreeOpen());
    const key = "grp-edit-001";
    const a = await request(app)
      .post(`/api/events/${SCENARIO.slug}/register/checkout`)
      .set("Authorization", authHeader)
      .send({ idempotencyKey: key, lineItems: [guest("Primera", "primera@test.local")] });
    expect(a.status).toBe(200);
    const b = await request(app)
      .post(`/api/events/${SCENARIO.slug}/register/checkout`)
      .set("Authorization", authHeader)
      .send({ idempotencyKey: key, lineItems: [guest("Corregida", "corregida@test.local")] });
    expect(b.status).toBe(200);
    const confirm = await request(app)
      .post(`/api/events/${SCENARIO.slug}/register/confirm`)
      .set("Authorization", authHeader)
      .send({ paymentPublicUuid: b.body.paymentPublicUuid });
    expect(confirm.body.success).toBe(true);
    const emails = (confirm.body.order.registrations as Array<{ participant_email?: string }>).map(
      (r) => r.participant_email,
    );
    expect(emails).toEqual(["corregida@test.local"]);
    expect(db.registrations.filter((r) => r.status === "confirmed")).toHaveLength(1);
  });

  it("same people again (double click / back and forth) resumes the SAME checkout", async () => {
    const { app, authHeader, db } = await mountRegistrationScenario(seeds.groupFreeOpen());
    const body = { idempotencyKey: "grp-dbl-001", lineItems: [guest("Misma", "misma@test.local")] };
    const a = await request(app).post(`/api/events/${SCENARIO.slug}/register/checkout`).set("Authorization", authHeader).send(body);
    const b = await request(app).post(`/api/events/${SCENARIO.slug}/register/checkout`).set("Authorization", authHeader).send(body);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(b.body.paymentPublicUuid).toBe(a.body.paymentPublicUuid);
    expect(db.payments.filter((p) => p.idempotency_key === "grp-dbl-001")).toHaveLength(1);
  });

  it("edit then revert: confirms the people of the latest call", async () => {
    const { app, authHeader } = await mountRegistrationScenario(seeds.groupFreeOpen());
    const key = "grp-revert-001";
    const call = (first: string, email: string) =>
      request(app)
        .post(`/api/events/${SCENARIO.slug}/register/checkout`)
        .set("Authorization", authHeader)
        .send({ idempotencyKey: key, lineItems: [guest(first, email)] });
    await call("Uno", "uno@test.local");
    await call("Dos", "dos@test.local");
    const last = await call("Uno", "uno@test.local");
    expect(last.status).toBe(200);
    const confirm = await request(app)
      .post(`/api/events/${SCENARIO.slug}/register/confirm`)
      .set("Authorization", authHeader)
      .send({ paymentPublicUuid: last.body.paymentPublicUuid });
    expect(confirm.body.order.registrations.map((r: { participant_email?: string }) => r.participant_email)).toEqual([
      "uno@test.local",
    ]);
  });
});
