import type { EventInsights } from "@shared/eventInsights";

/** Presentation helpers for Estadísticas (pure, unit-tested). */

export interface GroupSeries {
  key: string;
  /** null = the folded "other distances" series. */
  label: string | null;
  color: string;
  keys: string[];
}

export const chartColor = (slot: number, alpha?: number) => `hsl(var(--chart-${slot})${alpha == null ? "" : ` / ${alpha}`})`;

/**
 * One fixed color per distance, in the organizer's order. Colors never move when a filter is on.
 * More than 4 distances: the first 3 keep a color, the rest share the 4th.
 */
export function groupSeries(groups: EventInsights["groups"], only: string | null): GroupSeries[] {
  const own = groups.length <= 4 ? groups : groups.slice(0, 3);
  const rest = groups.slice(own.length);
  const all: GroupSeries[] = own.map((g, i) => ({ key: `g${i}`, label: g.label, color: chartColor(i + 1), keys: [g.key] }));
  if (only) {
    const hit = all.find((s) => s.keys[0] === only);
    if (hit) return [hit];
    const g = rest.find((r) => r.key === only);
    return g ? [{ key: "g3", label: g.label, color: chartColor(4), keys: [g.key] }] : all;
  }
  if (rest.length > 0) all.push({ key: "g3", label: null, color: chartColor(4), keys: rest.map((g) => g.key) });
  return all;
}

export const share = (part: number, whole: number) => (whole > 0 ? part / whole : 0);

/** Best run of `span` consecutive hours. */
export function peakWindow(heatmap: number[][], span = 4): { from: number; to: number; share: number } | null {
  const hours = Array.from({ length: 24 }, (_, h) => heatmap.reduce((s, row) => s + (row[h] ?? 0), 0));
  const total = hours.reduce((a, b) => a + b, 0);
  if (!total) return null;
  let best = { from: 0, n: -1 };
  for (let from = 0; from < 24; from++) {
    let n = 0;
    for (let i = 0; i < span; i++) n += hours[(from + i) % 24];
    if (n > best.n) best = { from, n };
  }
  return { from: best.from, to: (best.from + span) % 24, share: best.n / total };
}

export type Highlight =
  | { kind: "pace"; label: string; date: string; before: number; after: number }
  | { kind: "peak"; from: number; to: number; share: number }
  | { kind: "visitors"; share: number }
  | { kind: "topState"; name: string; share: number }
  | { kind: "age"; band: string; count: number }
  | { kind: "together"; count: number; share: number }
  | { kind: "vouchers"; count: number }
  | { kind: "unfinished"; count: number };

/** Below this, a "trend" is just a few people. */
export const MIN_RUNNERS_FOR_HIGHLIGHTS = 20;

export function buildHighlights(d: EventInsights): Highlight[] {
  const out: Highlight[] = [];
  const n = d.totals.confirmed;
  if (n >= MIN_RUNNERS_FOR_HIGHLIGHTS) {
    const e = d.stage_effect;
    if (e && Math.round(e.before_per_day) !== Math.round(e.after_per_day))
      out.push({ kind: "pace", label: e.label, date: e.date, before: e.before_per_day, after: e.after_per_day });
    const peak = peakWindow(d.heatmap);
    if (peak && peak.share >= 0.3) out.push({ kind: "peak", ...peak });
    const placed = d.local ? d.local.local + d.local.visitors : 0;
    if (d.local && placed >= n / 2) out.push({ kind: "visitors", share: d.local.visitors / placed });
    else if (d.states[0]) out.push({ kind: "topState", name: d.states[0].name, share: d.states[0].count / n });
    const band = d.pyramid.map((b) => ({ key: b.key, n: b.female + b.male + b.other })).sort((a, b) => b.n - a.n)[0];
    if (band?.n) out.push({ kind: "age", band: band.key, count: band.n });
    const together = d.party.pair + d.party.group;
    if (together > 0) out.push({ kind: "together", count: together, share: together / n });
  }
  // Checkout is event-wide, so it only fits the unfiltered view.
  if (!d.group) {
    if (d.checkout.voucher_open > 0) out.push({ kind: "vouchers", count: d.checkout.voucher_open });
    if (d.checkout.not_finished > 0) out.push({ kind: "unfinished", count: d.checkout.not_finished });
  }
  return out.slice(0, 6);
}
