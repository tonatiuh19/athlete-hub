/**
 * Who is this runner? Rules shared by group checkout and staff manual registration.
 *
 * A runner typed in by someone else (guest line, staff "create guest") carries a name, birth date
 * and email. When that email already belongs to an account, the registration may only be attached
 * to that account if the account is the same person; otherwise the buyer's (or a relative's)
 * account silently ends up holding somebody else's ticket.
 *
 * Runners managed by the buyer (minors, or "I manage this registration") don't need an email of
 * their own: they get a profile with an internal, non-deliverable address and the buyer holds the QR.
 */

/** RFC 2606 `.invalid` — can never be delivered; mail to it is skipped before reaching the provider. */
export const MANAGED_PARTICIPANT_EMAIL_DOMAIN = "managed.triboosport.invalid";

export function managedParticipantEmail(uuid: string): string {
  return `runner+${uuid.toLowerCase()}@${MANAGED_PARTICIPANT_EMAIL_DOMAIN}`;
}

/** True for the internal address of a runner managed by the buyer (never shown, never emailed). */
export function isManagedParticipantEmail(email: string | null | undefined): boolean {
  return String(email ?? "")
    .trim()
    .toLowerCase()
    .endsWith(`@${MANAGED_PARTICIPANT_EMAIL_DOMAIN}`);
}

function nameTokens(value: string | null | undefined): string[] {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z\u00f1]+/g, " ")
    .split(" ")
    .filter(Boolean);
}

function dateOnly(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  const match = String(value).trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

export interface TypedParticipantIdentity {
  firstName: string;
  lastName: string;
  dateOfBirth: string;
}

export interface AccountIdentity {
  first_name?: string | null;
  last_name?: string | null;
  date_of_birth?: string | Date | null;
}

/**
 * Same person? Birth date must match when the account has one; names are compared ignoring
 * accents, case, punctuation and word order ("MISAEL / SANTIZ LOPEZ" = "Misael santiz Lopez / Santiz").
 * The typed first given name and at least one typed surname must appear in the account's name.
 */
export function participantMatchesAccount(
  typed: TypedParticipantIdentity,
  account: AccountIdentity,
): boolean {
  const accountDob = dateOnly(account.date_of_birth);
  const typedDob = dateOnly(typed.dateOfBirth);
  if (accountDob && typedDob && accountDob !== typedDob) return false;

  const accountTokens = new Set([
    ...nameTokens(account.first_name),
    ...nameTokens(account.last_name),
  ]);
  const firstTokens = nameTokens(typed.firstName);
  const lastTokens = nameTokens(typed.lastName);
  if (!accountTokens.size || !firstTokens.length || !lastTokens.length) return false;
  if (!accountTokens.has(firstTokens[0])) return false;
  return lastTokens.some((token) => accountTokens.has(token));
}

/** Stable codes returned when a typed runner can't be attached to the account behind the email. */
export const PARTICIPANT_IDENTITY_ERROR_CODES = {
  /** The buyer typed their own email for another runner. */
  guestEmailIsPurchaser: "guest_email_is_purchaser",
  /** The email belongs to an account of a different person (name / birth date differ). */
  guestEmailBelongsToOtherPerson: "guest_email_belongs_to_other_person",
  /** The email belongs to a suspended / removed account. */
  guestEmailUnavailable: "guest_email_unavailable",
  /** No email and the runner isn't managed by the buyer. */
  guestEmailRequired: "guest_email_required",
} as const;

export type ParticipantIdentityErrorCode =
  (typeof PARTICIPANT_IDENTITY_ERROR_CODES)[keyof typeof PARTICIPANT_IDENTITY_ERROR_CODES];

export type GuestIdentityDecision =
  | { kind: "link"; athleteId: number }
  | { kind: "create"; email: string }
  | { kind: "create_managed" }
  | { kind: "error"; code: ParticipantIdentityErrorCode };

/**
 * Pure decision for a typed runner. `existing` is the account (any status) owning `email`, if any.
 * - managed runners never borrow someone else's account: a missing, buyer-owned or other
 *   person's email gets an internal managed profile instead;
 * - non-managed runners must use an email that is theirs (new, or an account that matches them).
 */
export function decideGuestIdentity(input: {
  typed: TypedParticipantIdentity;
  email: string;
  managed: boolean;
  purchaserAthleteId: number | null;
  purchaserEmail: string | null;
  existing: (AccountIdentity & { id: number; usable: boolean }) | null;
}): GuestIdentityDecision {
  const email = input.email.trim().toLowerCase();
  const purchaserEmail = String(input.purchaserEmail ?? "").trim().toLowerCase();
  if (!email) {
    return input.managed
      ? { kind: "create_managed" }
      : { kind: "error", code: PARTICIPANT_IDENTITY_ERROR_CODES.guestEmailRequired };
  }

  const existing = input.existing;
  const isPurchaser =
    (purchaserEmail !== "" && email === purchaserEmail) ||
    (existing != null &&
      input.purchaserAthleteId != null &&
      Number(existing.id) === Number(input.purchaserAthleteId));

  if (isPurchaser) {
    // The buyer registering themselves through a guest card is still themselves.
    if (existing && existing.usable && participantMatchesAccount(input.typed, existing)) {
      return { kind: "link", athleteId: Number(existing.id) };
    }
    return input.managed
      ? { kind: "create_managed" }
      : { kind: "error", code: PARTICIPANT_IDENTITY_ERROR_CODES.guestEmailIsPurchaser };
  }

  if (!existing) return { kind: "create", email };

  if (existing.usable && participantMatchesAccount(input.typed, existing)) {
    return { kind: "link", athleteId: Number(existing.id) };
  }
  if (input.managed) return { kind: "create_managed" };
  return {
    kind: "error",
    code: existing.usable
      ? PARTICIPANT_IDENTITY_ERROR_CODES.guestEmailBelongsToOtherPerson
      : PARTICIPANT_IDENTITY_ERROR_CODES.guestEmailUnavailable,
  };
}
