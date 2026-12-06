import type { MarketplaceFilters } from "@/store/slices/marketplaceSlice";

/** Local calendar date as YYYY-MM-DD (never UTC — avoids off-by-one at night). */
export function toIsoDay(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export type DateShortcutId = "weekend" | "month" | "next3months";

export const DATE_SHORTCUT_IDS: DateShortcutId[] = ["weekend", "month", "next3months"];

/**
 * Date ranges for the quick filters. "weekend" is the upcoming Sat–Sun (or the current one
 * when today is Saturday/Sunday), "month" runs from today to the end of this month.
 */
export function dateShortcutRange(
  id: DateShortcutId,
  now = new Date(),
): { dateFrom: string; dateTo: string } {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (id === "weekend") {
    const dow = today.getDay(); // 0 Sun … 6 Sat
    const saturday = new Date(today);
    if (dow === 0) saturday.setDate(today.getDate() - 1);
    else saturday.setDate(today.getDate() + (6 - dow));
    const sunday = new Date(saturday);
    sunday.setDate(saturday.getDate() + 1);
    return { dateFrom: toIsoDay(dow === 0 ? today : saturday), dateTo: toIsoDay(sunday) };
  }
  if (id === "month") {
    const end = new Date(today.getFullYear(), today.getMonth() + 1, 0);
    return { dateFrom: toIsoDay(today), dateTo: toIsoDay(end) };
  }
  const end = new Date(today);
  end.setMonth(end.getMonth() + 3);
  return { dateFrom: toIsoDay(today), dateTo: toIsoDay(end) };
}

/** Which shortcut (if any) exactly matches the current range. */
export function activeDateShortcut(
  dateFrom: string,
  dateTo: string,
  now = new Date(),
): DateShortcutId | null {
  if (!dateFrom || !dateTo) return null;
  return (
    DATE_SHORTCUT_IDS.find((id) => {
      const r = dateShortcutRange(id, now);
      return r.dateFrom === dateFrom && r.dateTo === dateTo;
    }) ?? null
  );
}

export type PriceBucketId = "free" | "under500" | "500to1000" | "over1000";

/** Whole-peso price buckets (athlete-facing "from" price). */
export const PRICE_BUCKETS: { id: PriceBucketId; minPrice: string; maxPrice: string }[] = [
  { id: "free", minPrice: "", maxPrice: "0" },
  { id: "under500", minPrice: "", maxPrice: "500" },
  { id: "500to1000", minPrice: "500", maxPrice: "1000" },
  { id: "over1000", minPrice: "1000", maxPrice: "" },
];

export function activePriceBucket(minPrice: string, maxPrice: string): PriceBucketId | null {
  if (!minPrice && !maxPrice) return null;
  return PRICE_BUCKETS.find((b) => b.minPrice === minPrice && b.maxPrice === maxPrice)?.id ?? null;
}

/** Filters that narrow results (search text and sort excluded) — drives the "Filtros (n)" badge. */
export function countActiveFilters(f: MarketplaceFilters): number {
  let n = 0;
  if (f.sport) n += 1;
  if (f.organizer) n += 1;
  if (f.geoCityId || f.city) n += 1;
  if (f.dateFrom || f.dateTo) n += 1;
  if (f.minPrice || f.maxPrice) n += 1;
  return n;
}

const RECENT_KEY = "triboo.recentSearches";
const RECENT_MAX = 6;

/** Device-local recent searches (a per-viewer convenience; storage may be unavailable). */
export function readRecentSearches(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === "string" && v.trim() !== "").slice(0, RECENT_MAX)
      : [];
  } catch {
    return [];
  }
}

export function pushRecentSearch(query: string): string[] {
  const q = query.trim();
  if (q.length < 2) return readRecentSearches();
  const next = [q, ...readRecentSearches().filter((v) => v.toLowerCase() !== q.toLowerCase())].slice(
    0,
    RECENT_MAX,
  );
  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    /* storage blocked — recents are optional */
  }
  return next;
}

export function clearRecentSearches(): void {
  try {
    window.localStorage.removeItem(RECENT_KEY);
  } catch {
    /* ignore */
  }
}
