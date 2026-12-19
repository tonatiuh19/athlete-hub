import { describe, expect, it } from "vitest";
import {
  decideGuestIdentity,
  isManagedParticipantEmail,
  managedParticipantEmail,
  participantMatchesAccount,
} from "@shared/participantIdentity";

const misaelTyped = { firstName: "MISAEL", lastName: "SANTIZ LOPEZ", dateOfBirth: "1968-12-02" };
// Real shapes from the REG-2626267-00021 incident.
const misaelAccount = {
  id: 20119591,
  first_name: "Misael santiz Lopez",
  last_name: "Santiz",
  date_of_birth: "1968-12-02",
};
const claudiaAccount = { id: 32300759, first_name: "CLAUDIA", last_name: "RUIZ", date_of_birth: "1981-09-25" };

describe("participantMatchesAccount", () => {
  it("matches ignoring case, accents and word order", () => {
    expect(participantMatchesAccount(misaelTyped, misaelAccount)).toBe(true);
    expect(
      participantMatchesAccount(
        { firstName: "José", lastName: "Peña Núñez", dateOfBirth: "1990-01-01" },
        { first_name: "jose", last_name: "pena nunez", date_of_birth: new Date("1990-01-01T00:00:00Z") },
      ),
    ).toBe(true);
  });

  it("rejects a different person (the buyer typed for someone else)", () => {
    expect(participantMatchesAccount(misaelTyped, claudiaAccount)).toBe(false);
  });

  it("rejects same name with a different birth date", () => {
    expect(participantMatchesAccount(misaelTyped, { ...misaelAccount, date_of_birth: "1970-01-01" })).toBe(false);
  });

  it("falls back to names when the account has no birth date", () => {
    expect(participantMatchesAccount(misaelTyped, { ...misaelAccount, date_of_birth: null })).toBe(true);
  });

  it("needs the first given name and at least one surname", () => {
    expect(
      participantMatchesAccount(
        { firstName: "Ana", lastName: "Ruiz", dateOfBirth: "1981-09-25" },
        claudiaAccount,
      ),
    ).toBe(false);
    expect(
      participantMatchesAccount({ firstName: "Claudia", lastName: "Gómez", dateOfBirth: "1981-09-25" }, claudiaAccount),
    ).toBe(false);
  });
});

describe("managed participant email", () => {
  it("is internal and recognizable", () => {
    const email = managedParticipantEmail("ABC-123");
    expect(email).toBe("runner+abc-123@managed.triboosport.invalid");
    expect(isManagedParticipantEmail(email)).toBe(true);
    expect(isManagedParticipantEmail(" Runner+X@MANAGED.TRIBOOSPORT.INVALID ")).toBe(true);
    expect(isManagedParticipantEmail("someone@gmail.com")).toBe(false);
    expect(isManagedParticipantEmail(null)).toBe(false);
  });
});

describe("decideGuestIdentity", () => {
  const base = {
    typed: misaelTyped,
    purchaserAthleteId: claudiaAccount.id,
    purchaserEmail: "roxana-ruiz83@hotmail.com",
  };
  const claudiaExisting = { ...claudiaAccount, usable: true };

  it("REG-2626267-00021: buyer's own email for another runner is blocked", () => {
    expect(
      decideGuestIdentity({ ...base, email: "Roxana-Ruiz83@hotmail.com ", managed: false, existing: claudiaExisting }),
    ).toEqual({ kind: "error", code: "guest_email_is_purchaser" });
  });

  it("buyer's own email + managed → a separate managed profile", () => {
    expect(
      decideGuestIdentity({ ...base, email: "roxana-ruiz83@hotmail.com", managed: true, existing: claudiaExisting }),
    ).toEqual({ kind: "create_managed" });
  });

  it("buyer typing themselves in a guest card links to their own account", () => {
    expect(
      decideGuestIdentity({
        ...base,
        typed: { firstName: "Claudia", lastName: "Ruiz", dateOfBirth: "1981-09-25" },
        email: "roxana-ruiz83@hotmail.com",
        managed: false,
        existing: claudiaExisting,
      }),
    ).toEqual({ kind: "link", athleteId: claudiaAccount.id });
  });

  it("REG-3046267-00100: buyer's second account (another email, buyer's identity) is another person → blocked", () => {
    expect(
      decideGuestIdentity({
        ...base,
        typed: { firstName: "Santiago", lastName: "Salazar", dateOfBirth: "2015-04-01" },
        email: "work@example.com",
        managed: false,
        existing: { id: 32299763, first_name: "Jacqueline", last_name: "Sanchez", date_of_birth: "1985-01-01", usable: true },
      }),
    ).toEqual({ kind: "error", code: "guest_email_belongs_to_other_person" });
  });

  it("the runner's own existing account is linked", () => {
    expect(
      decideGuestIdentity({
        ...base,
        email: "mslsantiz@gmail.com",
        managed: false,
        existing: { ...misaelAccount, usable: true },
      }),
    ).toEqual({ kind: "link", athleteId: misaelAccount.id });
  });

  it("a new email creates the runner with that email", () => {
    expect(decideGuestIdentity({ ...base, email: "New@Mail.com", managed: false, existing: null })).toEqual({
      kind: "create",
      email: "new@mail.com",
    });
  });

  it("no email: managed → internal profile; not managed → required", () => {
    expect(decideGuestIdentity({ ...base, email: "  ", managed: true, existing: null })).toEqual({ kind: "create_managed" });
    expect(decideGuestIdentity({ ...base, email: "", managed: false, existing: null })).toEqual({
      kind: "error",
      code: "guest_email_required",
    });
  });

  it("another person's email + managed → internal profile (never borrows their account)", () => {
    expect(
      decideGuestIdentity({ ...base, email: "x@y.com", managed: true, existing: { ...claudiaExisting, id: 5 } }),
    ).toEqual({ kind: "create_managed" });
  });

  it("suspended / removed account email is unavailable, even with a matching name", () => {
    expect(
      decideGuestIdentity({
        ...base,
        email: "mslsantiz@gmail.com",
        managed: false,
        existing: { ...misaelAccount, usable: false },
      }),
    ).toEqual({ kind: "error", code: "guest_email_unavailable" });
  });

  it("buyer email matched by account id even if the buyer's stored email differs in case", () => {
    expect(
      decideGuestIdentity({
        ...base,
        purchaserEmail: null,
        email: "roxana-ruiz83@hotmail.com",
        managed: false,
        existing: claudiaExisting,
      }),
    ).toEqual({ kind: "error", code: "guest_email_is_purchaser" });
  });
});
