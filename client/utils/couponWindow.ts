/** Coupon validity windows: stored UTC, shown and edited in the event's timezone. */

export type CouponWindowStatus = "always" | "scheduled" | "active" | "expiringSoon" | "expired";

const SOON_MS = 72 * 60 * 60 * 1000;

/** API DATETIME (UTC) → Date. Accepts ISO with Z or "YYYY-MM-DD HH:MM:SS". */
export function parseUtcDateTime(value: string | null | undefined): Date | null {
  if (!value) return null;
  const s = String(value).trim();
  const iso = /[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? s : `${s.replace(" ", "T")}Z`;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function couponWindowStatus(
  validFrom: string | null | undefined,
  validUntil: string | null | undefined,
  now: Date = new Date(),
): CouponWindowStatus {
  const from = parseUtcDateTime(validFrom);
  const until = parseUtcDateTime(validUntil);
  if (until && until.getTime() < now.getTime()) return "expired";
  if (from && from.getTime() > now.getTime()) return "scheduled";
  if (until && until.getTime() - now.getTime() < SOON_MS) return "expiringSoon";
  if (!from && !until) return "always";
  return "active";
}

/** Human date/time in the event timezone, e.g. "31 dic 2026, 23:59". */
export function formatCouponDate(value: string | null | undefined, timeZone: string, locale: string): string {
  const d = parseUtcDateTime(value);
  if (!d) return "";
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone }).format(d);
  } catch {
    return d.toISOString();
  }
}

/** UTC → `YYYY-MM-DDTHH:mm` wall clock in the event timezone (for the picker). */
export function utcToEventLocalInput(value: string | null | undefined, timeZone: string): string {
  const d = parseUtcDateTime(value);
  if (!d) return "";
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}
