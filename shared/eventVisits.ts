/** Anonymous visit counting for the public event page: a source and a campaign, never a person. */
export const VISIT_SOURCES = ["facebook", "instagram", "whatsapp", "google", "tiktok", "email", "direct", "triboo", "other"] as const;
export type VisitSource = (typeof VISIT_SOURCES)[number];

export interface TrackEventVisitRequest {
  source: VisitSource;
  campaign?: string | null;
}

const RULES: Array<[VisitSource, RegExp]> = [
  ["instagram", /(^|\.)instagram\.com$|^ig$|^instagram/],
  ["whatsapp", /(^|\.)whatsapp\.com$|^wa\.me$|^whatsapp|^wa$/],
  ["facebook", /(^|\.)facebook\.com$|(^|\.)fb\.(com|me)$|^facebook|^fb$|^meta$/],
  ["google", /(^|\.)google\.[a-z.]+$|^google/],
  ["tiktok", /(^|\.)tiktok\.com$|^tiktok/],
  ["email", /^e-?mail|^newsletter|^resend|(^|\.)mail\.[a-z.]+$/],
];
/** Set by the vanity-host redirect ({event}.triboosport.com), which would otherwise hide the real referrer. */
export const VISIT_SOURCE_PARAM = "tsrc";

const match = (raw: string): VisitSource | null => RULES.find(([, re]) => re.test(raw))?.[0] ?? null;

/** Letters, digits, space, - _ . only; anything email- or phone-like is dropped entirely. */
export function sanitizeCampaign(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const v = raw.trim();
  if (/@|\d{8,}/.test(v)) return "";
  return v.replace(/[^\p{L}\p{N} ._-]+/gu, "").replace(/\s+/g, " ").trim().slice(0, 80);
}

/** utm_source wins, then ad click ids, then the referrer host. */
export function classifyVisit(input: { search: string; referrer: string; host: string }): { source: VisitSource; campaign: string } {
  const q = new URLSearchParams(input.search);
  const campaign = sanitizeCampaign(q.get("utm_campaign") ?? "");
  const utm = (q.get("utm_source") ?? "").trim().toLowerCase();
  if (utm) return { source: match(utm) ?? "other", campaign };
  const carried = q.get(VISIT_SOURCE_PARAM) as VisitSource | null;
  if (carried && VISIT_SOURCES.includes(carried)) return { source: carried, campaign };
  let refHost = "";
  try {
    refHost = input.referrer ? new URL(input.referrer).hostname.toLowerCase() : "";
  } catch {
    /* malformed referrer = none */
  }
  const byRef = refHost ? match(refHost) : null;
  if (byRef && byRef !== "google") return { source: byRef, campaign };
  if (q.has("fbclid")) return { source: "facebook", campaign };
  if (q.has("ttclid")) return { source: "tiktok", campaign };
  if (q.has("gclid") || byRef) return { source: "google", campaign };
  if (!refHost) return { source: "direct", campaign };
  const bare = (h: string) => h.replace(/^www\./, "").split(":")[0];
  if (bare(refHost) === bare(input.host.toLowerCase()) || /(^|\.)triboosport\.com$/.test(refHost)) return { source: "triboo", campaign };
  return { source: "other", campaign };
}

export function isBotUserAgent(ua: string | undefined): boolean {
  return !ua || /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp\/|lighthouse|headless|curl|wget|python|axios|node-fetch/i.test(ua);
}
