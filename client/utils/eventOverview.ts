import { categoryDistanceKey, categoryDistanceLabel, categoryStageLabel } from "@shared/priceTiers";

/** Whole calendar days from `now` to the event start (date part only); negative once it passed. */
export function daysUntilEvent(startDate: string | Date | null | undefined, now = new Date()): number | null {
  if (!startDate) return null;
  const raw = typeof startDate === "string" ? startDate.slice(0, 10) : startDate.toISOString().slice(0, 10);
  const [y, m, d] = raw.split("-").map(Number);
  if (!y || !m || !d) return null;
  const start = Date.UTC(y, m - 1, d);
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((start - today) / 86_400_000);
}

export interface OverviewCategoryInput {
  id: number;
  name: string;
  capacity: number | null;
  sold_count: number;
  price_group?: string | null;
}

export interface DistanceSummary {
  key: string;
  label: string;
  sold: number;
  /** Sum of capacities when EVERY tier of the distance has one; else null (unlimited). */
  capacity: number | null;
  /** Bar width 0–100: share of capacity when known, else share of all registrations. */
  percent: number;
  /** Tiers that sold at least one spot, e.g. [{ label: "Preventa", sold: 92 }]. */
  stages: Array<{ label: string; sold: number }>;
}

/** One row per distance (21K, 6K…), price tiers merged, biggest first. */
export function summarizeDistances(categories: OverviewCategoryInput[]): DistanceSummary[] {
  const groups = new Map<string, { label: string; sold: number; caps: Array<number | null>; stages: Map<string, number> }>();
  for (const c of categories) {
    const key = categoryDistanceKey(c);
    const g = groups.get(key) ?? { label: categoryDistanceLabel(c), sold: 0, caps: [], stages: new Map() };
    const sold = Math.max(0, Number(c.sold_count) || 0);
    g.sold += sold;
    g.caps.push(c.capacity != null && c.capacity > 0 ? Number(c.capacity) : null);
    const stage = categoryStageLabel(c);
    if (stage && sold > 0) g.stages.set(stage, (g.stages.get(stage) ?? 0) + sold);
    groups.set(key, g);
  }
  const total = [...groups.values()].reduce((s, g) => s + g.sold, 0);
  return [...groups.entries()]
    .map(([key, g]) => {
      const capacity = g.caps.length > 0 && g.caps.every((c) => c != null) ? g.caps.reduce((s, c) => s + (c ?? 0), 0) : null;
      const percent = capacity ? (g.sold / capacity) * 100 : total > 0 ? (g.sold / total) * 100 : 0;
      return {
        key,
        label: g.label,
        sold: g.sold,
        capacity,
        percent: Math.min(100, Math.round(percent)),
        stages: [...g.stages.entries()].map(([label, sold]) => ({ label, sold })),
      };
    })
    .sort((a, b) => b.sold - a.sold || a.label.localeCompare(b.label));
}

export type AttentionKind = "paidUnregistered" | "unpaidReused" | "unpaid" | "oxxoPending" | "pending" | "waitlist" | "cancelled";

export interface AttentionItem {
  kind: AttentionKind;
  count: number;
  tone: "danger" | "warning" | "neutral";
  /** Runner names to show under the line (unpaid items). */
  names?: string[];
  amountCents?: number;
  /** ISO time the first OXXO voucher expires. */
  expiresAt?: string | null;
}

/** What the organizer should look at, most urgent first. Money items only when `finance` is visible. */
export function buildAttentionItems(input: {
  /** Confirmed registrations without a payment, each with why (finance only). */
  unpaidRegistrations?: Array<{ id: number; name: string; reason: "payment_reused" | "payment_missing" }> | null;
  /** Used when only a count is known (older payloads). */
  unpaidConfirmed?: number | null;
  oxxoPending?: { count: number; amount_cents: number; next_expires_at: string | null } | null;
  /** Money received without a registration. */
  paidUnregistered?: { count: number; amount_cents: number; names: string[] } | null;
  pendingCount: number;
  waitlistCount: number;
  cancelledCount: number;
}): AttentionItem[] {
  const items: AttentionItem[] = [];
  const rows = input.unpaidRegistrations ?? [];
  const reused = rows.filter((r) => r.reason === "payment_reused");
  const missingCount = Math.max(0, (input.unpaidConfirmed ?? rows.length) - reused.length);
  const names = (list: typeof rows) => list.map((r) => r.name || `#${r.id}`);
  if ((input.paidUnregistered?.count ?? 0) > 0) {
    items.push({
      kind: "paidUnregistered",
      count: input.paidUnregistered!.count,
      tone: "danger",
      names: input.paidUnregistered!.names.filter(Boolean),
      amountCents: input.paidUnregistered!.amount_cents,
    });
  }
  if (reused.length > 0) items.push({ kind: "unpaidReused", count: reused.length, tone: "danger", names: names(reused) });
  if (missingCount > 0) {
    items.push({
      kind: "unpaid",
      count: missingCount,
      tone: "danger",
      names: names(rows.filter((r) => r.reason === "payment_missing")),
    });
  }
  if ((input.oxxoPending?.count ?? 0) > 0) {
    items.push({
      kind: "oxxoPending",
      count: input.oxxoPending!.count,
      tone: "neutral",
      amountCents: input.oxxoPending!.amount_cents,
      expiresAt: input.oxxoPending!.next_expires_at,
    });
  }
  if (input.pendingCount > 0) items.push({ kind: "pending", count: input.pendingCount, tone: "warning" });
  if (input.waitlistCount > 0) items.push({ kind: "waitlist", count: input.waitlistCount, tone: "warning" });
  if (input.cancelledCount > 0) items.push({ kind: "cancelled", count: input.cancelledCount, tone: "neutral" });
  return items;
}


/** Totals for the "pace" strip: today, last 7 days and the 7 days before (for the trend). */
export function registrationPace(series: Array<{ date: string; count: number }>, today: string) {
  const dayMs = 86_400_000;
  const t0 = new Date(`${today}T00:00:00Z`).getTime();
  let todayCount = 0;
  let last7 = 0;
  let prev7 = 0;
  for (const d of series) {
    const ago = Math.round((t0 - new Date(`${d.date}T00:00:00Z`).getTime()) / dayMs);
    if (ago === 0) todayCount += d.count;
    if (ago >= 0 && ago < 7) last7 += d.count;
    else if (ago >= 7 && ago < 14) prev7 += d.count;
  }
  return { today: todayCount, last7, prev7, dailyAvg7: Math.round((last7 / 7) * 10) / 10 };
}

export interface OverviewMilestone {
  kind: "stageEnds" | "registrationCloses" | "race";
  /** Stage name for `stageEnds` (e.g. "Preventa"). */
  label?: string;
  date: string;
  days: number;
}

/**
 * Next key dates for the Resumen header: when the current price stage ends,
 * when registration closes and race day. Only future dates, soonest first, max `limit`.
 */
export function nextMilestones(
  input: {
    categories: Array<OverviewCategoryInput & { registration_closes_at?: string | null }>;
    registrationClosesAt?: string | null;
    startDate: string;
  },
  now = new Date(),
  limit = 2,
): OverviewMilestone[] {
  const nowMs = now.getTime();
  const daysTo = (iso: string) => Math.max(0, Math.ceil((new Date(iso).getTime() - nowMs) / 86_400_000));
  const future = (iso?: string | null) => Boolean(iso) && new Date(iso as string).getTime() > nowMs;
  const out: OverviewMilestone[] = [];
  const closeMs = input.registrationClosesAt ? new Date(input.registrationClosesAt).getTime() : null;

  // Current stage = the earliest future stage close that ends before the event-wide close.
  const stageEnds = input.categories
    .filter((c) => future(c.registration_closes_at))
    .filter((c) => closeMs == null || new Date(c.registration_closes_at as string).getTime() < closeMs - 86_400_000)
    .sort((a, b) => new Date(a.registration_closes_at as string).getTime() - new Date(b.registration_closes_at as string).getTime());
  if (stageEnds[0]) {
    const c = stageEnds[0];
    out.push({ kind: "stageEnds", label: categoryStageLabel(c) || c.name, date: c.registration_closes_at as string, days: daysTo(c.registration_closes_at as string) });
  }
  if (future(input.registrationClosesAt)) {
    out.push({ kind: "registrationCloses", date: input.registrationClosesAt as string, days: daysTo(input.registrationClosesAt as string) });
  }
  if (future(input.startDate)) out.push({ kind: "race", date: input.startDate, days: daysTo(input.startDate) });
  return out.sort((a, b) => a.days - b.days).slice(0, limit);
}

/** Text an organizer can paste on WhatsApp / Instagram to push registrations. */
export function momentumShareParts(distances: DistanceSummary[]) {
  const top = distances[0];
  return { topDistance: top && top.sold > 0 ? top.label : null };
}
