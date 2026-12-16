/**
 * Athlete-facing price DISPLAY rules (event page, previews, marketplace "Desde", SEO offers).
 *
 * - pass_through events show the TICKET (list) price plus a "+ service fee" note with no
 *   amount; fees and the total only appear in checkout (computed per payment method).
 * - absorb_all events show their final price (list price == what the athlete pays).
 *
 * "Desde" / SEO offers use the categories athletes can still buy at a revealed price:
 * closed price stages are dropped, and FUTURE tiers of a price group (any not-yet-open tier
 * that is not the group's first one) never define the "from" price. When nothing is left the
 * lowest overall price is used. MARKETPLACE_MIN_PRICE_JOIN_SQL mirrors this rule exactly.
 */
import { getCategoryWindowStatus, type RegistrationWindowRow } from "./eventLifecycle.js";
import { priceGroupKey } from "./priceTiers.js";
import type { FeePresentation } from "./checkoutBreakdown.js";

export interface PriceDisplayCategory
  extends Pick<RegistrationWindowRow, "registration_opens_at" | "registration_closes_at"> {
  id: number;
  price_cents: number;
  price_group?: string | null;
}

/** True when the page shows the list price + "+ service fee" note (fees added at checkout). */
export function showsServiceFeeNote(
  feePresentation: FeePresentation | string | null | undefined,
  listPriceCents: number,
): boolean {
  return feePresentation !== "absorb_all" && Number(listPriceCents) > 0;
}

/** Cents shown on event-facing surfaces: always the category list price. */
export function displayPriceCents(category: Pick<PriceDisplayCategory, "price_cents">): number {
  return Math.max(0, Math.round(Number(category.price_cents) || 0));
}

const instant = (v: Date | string | null | undefined): number | null => {
  if (!v) return null;
  if (v instanceof Date) return Number.isFinite(v.getTime()) ? v.getTime() : null;
  const s = String(v);
  const t = Date.parse(s.includes("T") ? s : `${s.replace(" ", "T")}Z`);
  return Number.isFinite(t) ? t : null;
};

/**
 * A not-yet-open tier that has an earlier sibling in its price group (2+ members).
 * Its price is not revealed yet, so it must not define "Desde" / SEO offers.
 */
export function isFutureTier<T extends PriceDisplayCategory>(
  category: T,
  all: T[],
  nowMs: number = Date.now(),
): boolean {
  const key = priceGroupKey(category.price_group);
  if (!key) return false;
  if (getCategoryWindowStatus(category, nowMs) !== "not_open") return false;
  const opens = instant(category.registration_opens_at);
  return all.some((o) => {
    if (o.id === category.id || priceGroupKey(o.price_group) !== key) return false;
    const oOpens = instant(o.registration_opens_at);
    if (oOpens == null) return true;
    if (opens == null) return false;
    return oOpens < opens || (oOpens === opens && o.id < category.id);
  });
}

/** Categories that define "Desde" and SEO offers (see module doc). */
export function fromPriceCategories<T extends PriceDisplayCategory>(
  categories: T[],
  nowMs: number = Date.now(),
): T[] {
  const live = categories.filter(
    (c) => getCategoryWindowStatus(c, nowMs) !== "closed" && !isFutureTier(c, categories, nowMs),
  );
  return live.length ? live : categories;
}

/** Lowest displayed price ("Desde"), or null when there are no categories. */
export function minFromPriceCents<T extends PriceDisplayCategory>(
  categories: T[],
  nowMs: number = Date.now(),
): number | null {
  const list = fromPriceCategories(categories, nowMs);
  if (list.length === 0) return null;
  return Math.min(...list.map(displayPriceCents));
}
