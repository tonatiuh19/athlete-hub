/** Age/gender rules for event category eligibility — shared by client and server. */

export type CategoryRestrictionLike = {
  min_age?: number | null;
  max_age?: number | null;
  gender_restriction?: string | null;
};

export type AthleteEligibilityLike = {
  date_of_birth?: string | Date | null;
  gender?: string | null;
};

export type CategoryEligibilityResult =
  | { eligible: true }
  | { eligible: false; reason: "missing_profile" | "age" | "gender" };

/**
 * Coerce mysql2 Date objects / ISO datetimes to YYYY-MM-DD.
 * Critical: never use String(date).slice(0, 10) — that yields "Tue Jul 14".
 */
function toDateOnly(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  const raw = String(value).trim();
  if (!raw) return null;
  const match = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

/** Age in full years on a reference date (YYYY-MM-DD). */
export function ageOnReferenceDate(
  dateOfBirth: string | Date,
  referenceDate: string | Date,
): number | null {
  const dob = toDateOnly(dateOfBirth);
  const ref = toDateOnly(referenceDate);
  if (!dob || !ref) return null;
  const [by, bm, bd] = dob.split("-").map(Number);
  const [ry, rm, rd] = ref.split("-").map(Number);
  let age = ry - by;
  if (rm < bm || (rm === bm && rd < bd)) age -= 1;
  return age >= 0 ? age : null;
}

export function evaluateCategoryEligibility(
  category: CategoryRestrictionLike,
  athlete: AthleteEligibilityLike,
  referenceDate: string | Date,
): CategoryEligibilityResult {
  const dateOfBirth = toDateOnly(athlete.date_of_birth);
  const needsAge = category.min_age != null || category.max_age != null;
  const needsGender =
    category.gender_restriction != null && category.gender_restriction !== "any";

  if ((needsAge && !dateOfBirth) || (needsGender && !athlete.gender)) {
    return { eligible: false, reason: "missing_profile" };
  }

  if (needsAge && dateOfBirth) {
    const age = ageOnReferenceDate(dateOfBirth, referenceDate);
    if (age == null) return { eligible: false, reason: "age" };
    if (category.min_age != null && age < category.min_age) {
      return { eligible: false, reason: "age" };
    }
    if (category.max_age != null && age > category.max_age) {
      return { eligible: false, reason: "age" };
    }
  }

  if (needsGender && athlete.gender) {
    const restriction = category.gender_restriction!;
    if (
      (restriction === "male" || restriction === "female") &&
      athlete.gender !== restriction
    ) {
      return { eligible: false, reason: "gender" };
    }
  }

  return { eligible: true };
}

/** Pick the first eligible category by sort_order (caller should pre-sort). */
export function suggestCategoryId<T extends CategoryRestrictionLike & { id: number }>(
  categories: T[],
  athlete: AthleteEligibilityLike,
  referenceDate: string | Date,
): number | null {
  for (const cat of categories) {
    if (evaluateCategoryEligibility(cat, athlete, referenceDate).eligible) {
      return cat.id;
    }
  }
  return null;
}

export type RegistrationEligibilitySnapshot = CategoryRestrictionLike & {
  registration_id: number;
  event_title: string;
  category_name: string;
  /** Event start: the age reference date used at checkout */
  event_start_date: string | Date;
};

export type EligibilityConflict = {
  registration_id: number;
  event_title: string;
  category_name: string;
  reason: "age" | "gender" | "missing_profile";
  min_age: number | null;
  max_age: number | null;
  gender_restriction: string | null;
};

function sameDate(a: unknown, b: unknown): boolean {
  return toDateOnly(a) === toDateOnly(b);
}

/**
 * Registrations (active, already filtered by the caller) that the athlete is eligible for with
 * the current profile but would NOT be with the proposed gender / date of birth.
 * Only gender/DOB changes count; legacy registrations already out of rule are not re-flagged.
 */
export function findProfileChangeEligibilityConflicts(
  registrations: RegistrationEligibilitySnapshot[],
  current: AthleteEligibilityLike,
  next: AthleteEligibilityLike,
): EligibilityConflict[] {
  const genderChanged = (current.gender ?? null) !== (next.gender ?? null);
  const dobChanged = !sameDate(current.date_of_birth, next.date_of_birth);
  if (!genderChanged && !dobChanged) return [];
  const out: EligibilityConflict[] = [];
  for (const reg of registrations) {
    const before = evaluateCategoryEligibility(reg, current, reg.event_start_date);
    if (!before.eligible) continue;
    const after = evaluateCategoryEligibility(reg, next, reg.event_start_date);
    if (!("reason" in after)) continue;
    out.push({
      registration_id: reg.registration_id,
      event_title: reg.event_title,
      category_name: reg.category_name,
      reason: after.reason,
      min_age: reg.min_age ?? null,
      max_age: reg.max_age ?? null,
      gender_restriction: reg.gender_restriction ?? null,
    });
  }
  return out;
}

/** Human rule for a conflict, e.g. "ages 18–39" / "edades 18–39", "women only" / "solo mujeres". */
export function describeEligibilityRule(
  conflict: Pick<EligibilityConflict, "reason" | "min_age" | "max_age" | "gender_restriction">,
  locale: "en" | "es",
): string {
  const en = locale === "en";
  if (conflict.reason === "gender") {
    if (conflict.gender_restriction === "female") return en ? "women only" : "solo mujeres";
    if (conflict.gender_restriction === "male") return en ? "men only" : "solo hombres";
  }
  const { min_age: min, max_age: max } = conflict;
  if (min != null && max != null) return en ? `ages ${min}–${max} on race day` : `edades de ${min} a ${max} años el día del evento`;
  if (min != null) return en ? `age ${min}+ on race day` : `${min} años o más el día del evento`;
  if (max != null) return en ? `age ${max} or younger on race day` : `${max} años o menos el día del evento`;
  return en ? "category profile requirements" : "requisitos de perfil de la categoría";
}

export function eligibilityConflictMessage(conflict: EligibilityConflict, locale: "en" | "es"): string {
  const rule = describeEligibilityRule(conflict, locale);
  return locale === "en"
    ? `You can't save this change: your registration for "${conflict.event_title}" (${conflict.category_name}) requires ${rule}. Contact the event organizer to change your category first.`
    : `No puedes guardar este cambio: tu inscripción a "${conflict.event_title}" (${conflict.category_name}) requiere ${rule}. Contacta al organizador del evento para cambiar primero tu categoría.`;
}
