// DayPicker locales extend the date-fns ones with translated calendar aria labels
// ("Ir al mes anterior"…), and stay valid for date-fns `format`.
import { es, enUS } from "react-day-picker/locale";
import { normalizeLocale } from "@shared/i18n";

export function getDateFnsLocale(language: string) {
  return normalizeLocale(language) === "en" ? enUS : es;
}

export function getNumberLocale(language: string) {
  return normalizeLocale(language) === "en" ? "en-US" : "es-MX";
}

/** Stripe Connect embedded components locale (must match their supported codes). */
export function getStripeConnectLocale(language: string) {
  return normalizeLocale(language) === "en" ? "en-US" : "es-MX";
}
