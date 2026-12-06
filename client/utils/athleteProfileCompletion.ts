import { isSelectableAthleteGender, type AthleteUser } from "@shared/api";
import {
  findPendingRegistrationReturnPath,
  hasPendingRegistrationAuth,
  loadPendingGroupAuthRegistrationSession,
} from "@/utils/registrationSessionStorage";
import { normalizeSsoReturnTo } from "@/utils/ssoReturnStorage";

export function athleteNeedsProfileCompletion(
  user: AthleteUser | null | undefined,
): boolean {
  return Boolean(user && (!user.dateOfBirth || !user.gender));
}

/**
 * Event registration needs date of birth and a male/female gender (awards,
 * gender categories, shirts). Legacy `other` / `prefer_not_to_say` athletes
 * are asked to choose before registering.
 */
export function athleteNeedsEventProfileCompletion(
  user: AthleteUser | null | undefined,
): boolean {
  return Boolean(
    user && (!user.dateOfBirth || !isSelectableAthleteGender(user.gender)),
  );
}

export function athletePostAuthPath(
  user: AthleteUser | null | undefined,
  returnTo?: string | null,
): string {
  const safeReturnTo = normalizeSsoReturnTo(returnTo);
  const registrationReturn = findPendingRegistrationReturnPath(safeReturnTo);
  if (registrationReturn) {
    return registrationReturn;
  }
  if (athleteNeedsProfileCompletion(user)) {
    return "/portal/complete-profile";
  }
  return safeReturnTo || "/portal";
}

export function shouldResumeRegistrationAfterAuth(returnTo?: string | null): boolean {
  if (!returnTo?.startsWith("/events/")) return false;
  const slug = returnTo.match(/^\/events\/([^/]+)/)?.[1];
  if (!slug) return false;
  return (
    hasPendingRegistrationAuth(slug) ||
    Boolean(loadPendingGroupAuthRegistrationSession(slug))
  );
}
