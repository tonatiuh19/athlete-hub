/**
 * Festival-style price tiers.
 *
 * Categories that share a `price_group` (e.g. "6K") are consecutive price stages of one ticket
 * ("6K · Preventa" → "6K · Regular" → "6K · Extemporánea"), each with its own sales window.
 * Athletes see ONE card per group — the current tier — with a ladder of the others.
 * Categories without a group (every pre-existing event) are passed through untouched.
 */
import { getCategoryWindowStatus, type CategoryWindowStatus } from "./eventLifecycle.js";

export const PRICE_GROUP_MAX_LENGTH = 60;
const TIER_SEPARATOR = " · ";
/** Consecutive tiers usually end at hh:mm:59 and start at the next minute; allow that seam. */
const SEAM_TOLERANCE_MS = 60_000;

export interface PriceTierCategory {
  id: number;
  name: string;
  price_group?: string | null;
  registration_opens_at?: string | null;
  registration_closes_at?: string | null;
  sort_order?: number | null;
  /** Optional: with both set, a sold-out tier hands over to the next one early. */
  capacity?: number | null;
  sold_count?: number | null;
}

/** Window status, plus "sold_out": an on-sale tier whose spots ran out before its window ended. */
export type PriceTierStatus = CategoryWindowStatus | "sold_out";

export interface PriceTier<T extends PriceTierCategory> {
  category: T;
  /** Name without the "<group> · " prefix (e.g. "Preventa"). */
  label: string;
  status: PriceTierStatus;
  /** True when this tier opened before its own opening date because the previous one sold out. */
  openedEarly: boolean;
  isCurrent: boolean;
}

export interface PriceTierItem<T extends PriceTierCategory> {
  /** The category to render / sell (current tier, or the next / last one when none is open). */
  category: T;
  group: string | null;
  /** Ladder for grouped categories (2+ tiers); null = plain category, render as before. */
  tiers: PriceTier<T>[] | null;
  /** Zero-based position of `category` in `tiers`. */
  currentIndex: number;
  /** Next moment this card changes: opens (not_open), price rises / sales end (open). */
  nextChange: { at: string; kind: "opens" | "price_up" | "closes" } | null;
}

/** Trim, collapse whitespace, cap length; empty → null (ungrouped). */
export function normalizePriceGroup(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const v = String(raw).replace(/\s+/g, " ").trim().slice(0, PRICE_GROUP_MAX_LENGTH).trim();
  return v || null;
}

/** Grouping key: groups are case-insensitive ("6k" and "6K" are one ticket). */
export function priceGroupKey(raw: unknown): string | null {
  return normalizePriceGroup(raw)?.toLocaleLowerCase("es") ?? null;
}

/** "6K · Preventa" → "6K". Null when the name has no tier separator. */
export function suggestPriceGroup(name: string | null | undefined): string | null {
  const text = String(name ?? "");
  const at = text.indexOf(TIER_SEPARATOR);
  if (at <= 0) return null;
  return normalizePriceGroup(text.slice(0, at));
}

export function priceTierLabel(category: Pick<PriceTierCategory, "name" | "price_group">): string {
  const group = normalizePriceGroup(category.price_group);
  const prefix = group ? `${group}${TIER_SEPARATOR}` : "";
  if (prefix && category.name.startsWith(prefix)) {
    return category.name.slice(prefix.length).trim() || category.name;
  }
  return category.name;
}

/** API instants are ISO; bare "YYYY-MM-DD HH:MM:SS" DB digits are UTC (pool runs at +00:00). */
const ms = (value: string | null | undefined): number | null => {
  if (!value) return null;
  const text = String(value);
  const t = Date.parse(text.includes("T") ? text : `${text.replace(" ", "T")}Z`);
  return Number.isFinite(t) ? t : null;
};

const isSoldOut = (c: PriceTierCategory): boolean =>
  c.capacity != null && Number(c.capacity) > 0 && Number(c.sold_count ?? 0) >= Number(c.capacity);

/**
 * Effective status of each tier (already in ladder order). A tier that is on sale and sold out
 * becomes "sold_out" and the next tier opens right away instead of at its own opening date
 * (chaining when that one sells out too). The last tier never becomes "sold_out": it keeps the
 * regular sold-out / waitlist behavior. Early-opened tiers keep their own closing date.
 */
export function priceTierStatuses<T extends PriceTierCategory>(
  ordered: T[],
  nowMs: number = Date.now(),
): { status: PriceTierStatus; openedEarly: boolean }[] {
  const out: { status: PriceTierStatus; openedEarly: boolean }[] = [];
  ordered.forEach((t, i) => {
    let status: PriceTierStatus = getCategoryWindowStatus(t, nowMs);
    let openedEarly = false;
    if (status === "not_open" && i > 0 && out[i - 1].status === "sold_out") {
      status = "open";
      openedEarly = true;
    }
    if (status === "open" && i < ordered.length - 1 && isSoldOut(t)) status = "sold_out";
    out.push({ status, openedEarly });
  });
  return out;
}

/**
 * Server check: is this grouped category on sale early because the tier before it sold out?
 * `siblings` = the active categories of the same price group (the category itself included).
 */
export function isTierOpenedEarly<T extends PriceTierCategory>(
  categoryId: number,
  siblings: T[],
  nowMs: number = Date.now(),
): boolean {
  if (siblings.length < 2) return false;
  const ordered = sortTiers(siblings);
  const at = ordered.findIndex((t) => Number(t.id) === Number(categoryId));
  if (at < 0) return false;
  return priceTierStatuses(ordered, nowMs)[at].openedEarly;
}

/** Tier order: by opening time (unbounded first), then staff sort order, then id. */
export function sortTiers<T extends PriceTierCategory>(tiers: T[]): T[] {
  return [...tiers].sort((a, b) => {
    const ao = ms(a.registration_opens_at) ?? -Infinity;
    const bo = ms(b.registration_opens_at) ?? -Infinity;
    if (ao !== bo) return ao - bo;
    const so = (a.sort_order ?? 0) - (b.sort_order ?? 0);
    return so !== 0 ? so : a.id - b.id;
  });
}

/**
 * Collapse grouped categories into one item per group, keeping the original order (a group
 * sits where its first category was). Ungrouped categories map 1:1 with `tiers: null`.
 */
export function collapsePriceTiers<T extends PriceTierCategory>(
  categories: T[],
  nowMs: number = Date.now(),
): PriceTierItem<T>[] {
  const groups = new Map<string, T[]>();
  for (const c of categories) {
    const g = priceGroupKey(c.price_group);
    if (!g) continue;
    const list = groups.get(g) ?? [];
    list.push(c);
    groups.set(g, list);
  }

  const out: PriceTierItem<T>[] = [];
  const emitted = new Set<string>();
  for (const c of categories) {
    const g = priceGroupKey(c.price_group);
    const members = g ? groups.get(g)! : null;
    if (!g || !members || members.length < 2) {
      out.push({ category: c, group: normalizePriceGroup(c.price_group), tiers: null, currentIndex: 0, nextChange: null });
      continue;
    }
    if (emitted.has(g)) continue;
    emitted.add(g);

    const ordered = sortTiers(members);
    const effective = priceTierStatuses(ordered, nowMs);
    const statuses = effective.map((e) => e.status);
    let current = statuses.indexOf("open");
    if (current < 0) current = statuses.indexOf("not_open");
    if (current < 0) current = ordered.length - 1;

    const rep = ordered[current];
    const status = statuses[current];
    let nextChange: PriceTierItem<T>["nextChange"] = null;
    if (status === "not_open" && rep.registration_opens_at) {
      nextChange = { at: rep.registration_opens_at, kind: "opens" };
    } else if (status === "open" && rep.registration_closes_at) {
      const hasLater = statuses.slice(current + 1).some((s) => s === "not_open");
      nextChange = { at: rep.registration_closes_at, kind: hasLater ? "price_up" : "closes" };
    }

    out.push({
      category: rep,
      group: normalizePriceGroup(ordered[0].price_group),
      currentIndex: current,
      nextChange,
      tiers: ordered.map((t, i) => ({
        category: t,
        label: priceTierLabel(t),
        status: statuses[i],
        openedEarly: effective[i].openedEarly,
        isCurrent: i === current,
      })),
    });
  }
  return out;
}

/**
 * The stage now on sale for the same distance as `categoryId` ("12K · Preventa" closed →
 * "12K · Regular"). Null for ungrouped categories, when it is still this one, or in a gap.
 */
export function currentStageOf<T extends PriceTierCategory>(
  categoryId: number,
  categories: T[],
  nowMs: number = Date.now(),
): T | null {
  const item = collapsePriceTiers(categories, nowMs).find((i) =>
    i.tiers?.some((t) => Number(t.category.id) === Number(categoryId)),
  );
  if (!item || Number(item.category.id) === Number(categoryId)) return null;
  return priceTierItemStatus(item, nowMs) === "open" ? item.category : null;
}

/** What athletes can see right now: one category per price group + every ungrouped one. */
export function athleteVisibleCategories<T extends PriceTierCategory>(
  categories: T[],
  nowMs: number = Date.now(),
): T[] {
  return collapsePriceTiers(categories, nowMs).map((i) => i.category);
}

export interface PriceTierIssue {
  group: string;
  kind: "gap" | "overlap" | "missing_window";
  /** Tier names involved, in ladder order. */
  tiers: string[];
  from?: string | null;
  to?: string | null;
}

/**
 * Organizer checks for a group's ladder: every tier needs both bounds (the first may open
 * immediately, the last may run to the event's close), and consecutive tiers should neither
 * leave a gap (athletes can't buy) nor overlap (two prices at once).
 */
export function priceTierIssues<T extends PriceTierCategory>(categories: T[]): PriceTierIssue[] {
  const groups = new Map<string, T[]>();
  const display = new Map<string, string>();
  for (const c of categories) {
    const g = priceGroupKey(c.price_group);
    if (!g) continue;
    display.set(g, display.get(g) ?? normalizePriceGroup(c.price_group)!);
    groups.set(g, [...(groups.get(g) ?? []), c]);
  }
  const issues: PriceTierIssue[] = [];
  for (const [key, members] of groups) {
    if (members.length < 2) continue;
    const group = display.get(key)!;
    const ordered = sortTiers(members);
    ordered.forEach((t, i) => {
      const needsOpen = i > 0;
      const needsClose = i < ordered.length - 1;
      if ((needsOpen && !t.registration_opens_at) || (needsClose && !t.registration_closes_at)) {
        issues.push({ group, kind: "missing_window", tiers: [t.name] });
      }
    });
    for (let i = 0; i < ordered.length - 1; i++) {
      const a = ordered[i];
      const b = ordered[i + 1];
      const end = ms(a.registration_closes_at);
      const start = ms(b.registration_opens_at);
      if (end == null || start == null) continue;
      if (start - end > SEAM_TOLERANCE_MS) {
        issues.push({ group, kind: "gap", tiers: [a.name, b.name], from: a.registration_closes_at, to: b.registration_opens_at });
      } else if (start < end) {
        issues.push({ group, kind: "overlap", tiers: [a.name, b.name], from: b.registration_opens_at, to: a.registration_closes_at });
      }
    }
  }
  return issues;
}

/**
 * A tier's price is only revealed while it is (or was) on sale, or when it is the very first
 * tier announced before sales start. In a gap between tiers the card shows the NEXT tier —
 * its price stays hidden like any future tier (the ladder, card total and picker all use this).
 */
export function isTierPriceHidden<T extends PriceTierCategory>(
  item: Pick<PriceTierItem<T>, "tiers" | "currentIndex">,
): boolean {
  if (!item.tiers) return false;
  const current = item.tiers[item.currentIndex];
  return Boolean(current && current.status === "not_open" && item.currentIndex > 0);
}

/**
 * Server-side guard for saving a grouped category: the group's ladder (with the candidate
 * applied) must not overlap — otherwise two prices are on sale at once and the card would hide
 * one of them — and middle tiers need both bounds. Gaps are allowed (warned in the preview).
 * Returns an error message, or null when valid.
 */
export function priceTierSaveError<T extends PriceTierCategory>(siblingsWithCandidate: T[]): string | null {
  const issues = priceTierIssues(siblingsWithCandidate).filter((i) => i.kind !== "gap");
  if (issues.length === 0) return null;
  const i = issues[0];
  return i.kind === "overlap"
    ? `price_tier_overlap: "${i.tiers[0]}" and "${i.tiers[1]}" (group ${i.group}) would be on sale at the same time`
    : `price_tier_missing_window: "${i.tiers[0]}" needs both an opening and a closing date inside group ${i.group}`;
}

/**
 * Sales status of the card's category: the tier-aware status for grouped items (a tier opened
 * early by a sold-out predecessor reads "open"), the plain window status otherwise.
 */
export function priceTierItemStatus<T extends PriceTierCategory>(
  item: Pick<PriceTierItem<T>, "category" | "tiers" | "currentIndex">,
  nowMs: number = Date.now(),
): CategoryWindowStatus {
  const tier = item.tiers?.[item.currentIndex];
  if (!tier) return getCategoryWindowStatus(item.category, nowMs);
  return tier.status === "sold_out" ? "closed" : tier.status;
}

/**
 * Distance a category sells: its price group, else the "<group> · <stage>" name prefix
 * (organizers who never set price_group), else the name itself. Case-insensitive.
 */
export function categoryDistanceKey(category: Pick<PriceTierCategory, "name" | "price_group">): string {
  return (
    priceGroupKey(category.price_group) ??
    priceGroupKey(suggestPriceGroup(category.name)) ??
    String(category.name ?? "").trim().toLocaleLowerCase("es")
  );
}

/** Distinct distances among the event's categories (price stages of one distance count once). */
export function distinctDistanceCount(
  categories: ReadonlyArray<Pick<PriceTierCategory, "name" | "price_group">>,
): number {
  return new Set(categories.map(categoryDistanceKey)).size;
}

/** Display distance for a category: "6K" for "6K · Preventa" (group or name prefix), else the name. */
export function categoryDistanceLabel(category: Pick<PriceTierCategory, "name" | "price_group">): string {
  return normalizePriceGroup(category.price_group) ?? suggestPriceGroup(category.name) ?? category.name;
}

/** Price stage part of the name ("Preventa"), or null for a plain category. */
export function categoryStageLabel(category: Pick<PriceTierCategory, "name" | "price_group">): string | null {
  const group = normalizePriceGroup(category.price_group) ?? suggestPriceGroup(category.name);
  if (!group) return null;
  const stage = priceTierLabel({ name: category.name, price_group: group });
  return stage && stage !== category.name ? stage : null;
}
