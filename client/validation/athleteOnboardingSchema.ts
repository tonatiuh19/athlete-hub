import * as Yup from "yup";
import type { TFunction } from "i18next";
import { ageOnReferenceDate } from "@shared/categoryEligibility";
import { SELECTABLE_ATHLETE_GENDERS } from "@shared/api";

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function athleteDateOfBirthSchema(t: TFunction) {
  return Yup.string()
    .required(t("auth.athlete.dobRequired"))
    .matches(/^\d{4}-\d{2}-\d{2}$/, t("athletePortal.profile.validation.dateFormat"))
    .test("reasonable-age", t("auth.athlete.dobInvalid"), (value) => {
      if (!value) return false;
      const age = ageOnReferenceDate(value, todayIsoDate());
      return age != null && age >= 5 && age <= 100;
    });
}

/** Gender is required and limited to male/female (awards, gender categories, shirt cuts). */
export function athleteGenderSchema(t: TFunction) {
  return Yup.string()
    .oneOf([...SELECTABLE_ATHLETE_GENDERS], t("auth.athlete.genderInvalid"))
    .required(t("auth.athlete.genderRequired"));
}
