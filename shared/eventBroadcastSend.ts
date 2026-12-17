/**
 * Event notices (Comunicación) — pure helpers shared by the API and the staff UI:
 * recipient dedupe, per-recipient personalization, event-time formatting and the
 * "this is not marketing" content check.
 */

export const BROADCAST_BATCH_SIZE = 100;
export const DEFAULT_BROADCAST_FROM_EMAIL = "eventos@triboosport.com";

/** `{{{contact.first_name|fallback}}}` (Resend-style merge tag kept for template compatibility). */
const FIRST_NAME_TAG = /\{\{\{\s*contact\.first_name\s*(?:\|([^}]*))?\}\}\}/g;
const UNSUBSCRIBE_TAG = /\{\{\{\s*RESEND_UNSUBSCRIBE_URL\s*\}\}\}/g;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Fills the first-name tag (escaped, fallback when missing) and the unsubscribe URL. */
export function personalizeBroadcastHtml(
  html: string,
  recipient: { firstName?: string | null; unsubscribeUrl: string },
): string {
  const name = recipient.firstName?.trim();
  return html
    .replace(FIRST_NAME_TAG, (_m, fallback: string | undefined) =>
      escapeHtml(name || (fallback ?? "").trim()),
    )
    .replace(UNSUBSCRIBE_TAG, escapeHtml(recipient.unsubscribeUrl));
}

export interface BroadcastAudienceRow {
  email: string | null;
  first_name: string | null;
}

/** One email per address (case-insensitive), minus unsubscribed addresses. */
export function dedupeBroadcastAudience(
  rows: BroadcastAudienceRow[],
  unsubscribed: Iterable<string>,
): { recipients: Array<{ email: string; firstName: string | null }>; skippedUnsubscribed: number } {
  const blocked = new Set([...unsubscribed].map((e) => e.trim().toLowerCase()));
  const seen = new Set<string>();
  const recipients: Array<{ email: string; firstName: string | null }> = [];
  let skippedUnsubscribed = 0;
  for (const row of rows) {
    const email = String(row.email ?? "").trim().toLowerCase();
    if (!email || !email.includes("@") || seen.has(email)) continue;
    seen.add(email);
    if (blocked.has(email)) {
      skippedUnsubscribed += 1;
      continue;
    }
    recipients.push({ email, firstName: row.first_name?.trim() || null });
  }
  return { recipients, skippedUnsubscribed };
}

/** Race date/time as runners read it: in the EVENT's time zone, never the server's. */
export function formatEventDateLabel(
  startDate: Date,
  timeZone: string | null | undefined,
  locale: "es" | "en",
): string {
  const opts: Intl.DateTimeFormatOptions = { dateStyle: "full", timeStyle: "short" };
  const lang = locale === "en" ? "en-US" : "es-MX";
  try {
    return new Intl.DateTimeFormat(lang, { ...opts, timeZone: timeZone || "America/Mexico_City" }).format(startDate);
  } catch {
    return new Intl.DateTimeFormat(lang, { ...opts, timeZone: "America/Mexico_City" }).format(startDate);
  }
}

export type MarketingSignal = "discount" | "sale" | "otherEvents" | "sponsor" | "urgency";

/** Whole-word match that also works next to accented letters (\\b does not). */
const word = (alternatives: string) => new RegExp(`(?<![\\p{L}\\d])(?:${alternatives})(?![\\p{L}])`, "iu");

const SIGNALS: Array<{ kind: MarketingSignal; pattern: RegExp }> = [
  { kind: "discount", pattern: word(String.raw`descuentos?|cup[oó]n(es)?|c[oó]digo promocional|promo(ci[oó]n)?(es)?|\d{1,2}\s?%\s?(off|de descuento)|discount|coupon|promo code|% off`) },
  { kind: "sale", pattern: word(String.raw`c[oó]mpra(lo|la)|adqui[eé]rel[oa]|tienda oficial|merch|venta especial|precio especial|ofertas?|buy now|shop now|on sale`) },
  { kind: "otherEvents", pattern: word(String.raw`pr[oó]ximos? eventos?|nuestro siguiente evento|otras? carreras?|inscr[ií]bete (a|en) (la|el|nuestro)|next event|upcoming events|other races|sign up for our`) },
  { kind: "sponsor", pattern: word(String.raw`patrocinad[oa]r(es)?|nuestros? aliados?|sponsored by|our sponsors?|partner offer`) },
  { kind: "urgency", pattern: word(String.raw`[uú]ltimos lugares|no te lo pierdas|por tiempo limitado|s[oó]lo hoy|last chance|limited time|don'?t miss`) },
];

/** Wording that reads like advertising (the UI warns; notices must be about THIS event). */
export function detectMarketingSignals(...texts: Array<string | null | undefined>): MarketingSignal[] {
  const plain = texts
    .filter(Boolean)
    .join(" \n ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ");
  return SIGNALS.filter((s) => s.pattern.test(plain)).map((s) => s.kind);
}
