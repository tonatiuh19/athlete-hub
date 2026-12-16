/**
 * Short localized date. Pass the event's IANA `timeZone` for event-local dates (e.g. a price stage
 * opening at 00:00 Tulum must read "21 dic", not "20 dic" for a viewer in Mexico City).
 */
export function formatEventDate(iso: string, locale: string, timeZone?: string | null): string {
  try {
    return new Date(iso).toLocaleDateString(locale === "es" ? "es-MX" : "en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
      ...(timeZone ? { timeZone } : {}),
    });
  } catch {
    return iso;
  }
}

/**
 * Amount in cents → localized number without currency ("1,200" / "166.50").
 * Whole pesos stay clean; cents are never rounded away or shown as "166.5".
 * `locale` may be an app language ("es") or a number locale ("es-MX").
 */
export function formatMoneyCents(cents: number, locale: string): string {
  const numberLocale = locale === "es" ? "es-MX" : locale === "en" ? "en-US" : locale;
  const fractionDigits = Math.round(cents) % 100 === 0 ? 0 : 2;
  return (cents / 100).toLocaleString(numberLocale, {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
}

export function formatPriceMxn(cents: number, locale: string): string {
  // Summaries and the Pay button match the amount actually charged.
  return `$${formatMoneyCents(cents, locale)} MXN`;
}
