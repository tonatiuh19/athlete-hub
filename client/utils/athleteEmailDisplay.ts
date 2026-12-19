import { isManagedParticipantEmail } from "@shared/participantIdentity";

/**
 * Email as staff should read it. Runners managed by the buyer (minors, "I manage this
 * registration") have an internal non-deliverable address — show who holds their QR instead.
 */
export function displayAthleteEmail(
  email: string | null | undefined,
  t: (key: string) => string,
  fallback = "—",
): string {
  if (!email) return fallback;
  return isManagedParticipantEmail(email) ? t("staffPortal.registrations.managedByBuyerEmail") : email;
}
