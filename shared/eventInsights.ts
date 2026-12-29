/**
 * Event console › Estadísticas. Pure aggregation: rows in, chart-ready counts out.
 * Only aggregates leave the server (no names, emails, phones or individual answers).
 */
import { ageOn, placeKey } from "./eventCommunity.js";
import { dayKeyInZone } from "./dailyRegistrations.js";
import { MEXICO_STATES, resolveCity, resolveState } from "./mexicoPlaces.js";
import type { VisitSource } from "./eventVisits.js";

export interface InsightsCategory {
  id: number;
  /** Distance / ticket ("21K"): price tiers of the same ticket share it. */
  group_key: string;
  group_label: string;
  /** Price stage ("Preventa"); null when the ticket has a single price. */
  stage: string | null;
  price_cents: number;
  sort_order: number;
  opens_at: string | null;
}

export interface InsightsRegistration {
  category_id: number;
  /** Only confirmed runners count as people; the rest only matter for money (refund fees). */
  confirmed: boolean;
  created_at: string;
  checked_in_at: string | null;
  gender: string | null;
  date_of_birth: string | null;
  age_text: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  shirt: string | null;
  blood: string | null;
  order_id: number | null;
  method: string | null;
  paid_cents: number;
  refunded_cents: number;
  fees_cents: number;
  net_cents: number;
}

export interface NamedCount { name: string; count: number }

export interface EventInsights {
  generated_at: string;
  timezone: string;
  today: string;
  start_date: string;
  /** Applied distance filter (group key) or null = whole event. */
  group: string | null;
  groups: Array<{ key: string; label: string; count: number }>;
  totals: { confirmed: number; today: number; last7: number; prev7: number; avg_day: number; best_day: { date: string; count: number } | null };
  /** First sale → today, zero-filled, event-local days. */
  daily: Array<{ date: string; count: number; cumulative: number; by_group: Record<string, number>; net_cents: number }>;
  /** Days a new price stage started (after sales began). */
  stage_changes: Array<{ date: string; label: string }>;
  /** Average sales per day around the latest price change. */
  stage_effect: { label: string; date: string; before_per_day: number; after_per_day: number } | null;
  /** [weekday 0=Mon][hour 0-23], event-local. */
  heatmap: number[][];
  by_group: Array<{ key: string; label: string; count: number; stages: Array<{ label: string | null; count: number; price_cents: number }> }>;
  pyramid: Array<{ key: string; female: number; male: number; other: number }>;
  gender: { female: number; male: number; other: number };
  average_age: number | null;
  age_unknown: number;
  states: Array<{ code: string; name: string; count: number }>;
  foreign: NamedCount[];
  location_unidentified: number;
  location_asked: boolean;
  cities: NamedCount[];
  local: { local: number; visitors: number } | null;
  /** Runners by size of the purchase they came in. */
  party: { solo: number; pair: number; group: number; orders: number };
  money: {
    paid_cents: number;
    refunded_cents: number;
    fees_cents: number;
    net_cents: number;
    by_group: Array<{ key: string; label: string; net_cents: number }>;
    by_method: Array<{ method: string; count: number; paid_cents: number }>;
  };
  checkout: EventInsightsCheckout;
  shirts: { asked: boolean; cuts: string[]; sizes: string[]; cells: Array<{ cut: string; size: string; count: number }>; unknown: number };
  blood: { asked: boolean; types: NamedCount[] };
  checkin: { checked: number; total: number; by_hour: Array<{ hour: number; count: number }> };
  visits: EventInsightsVisits;
  sponsor_count: number;
}

export const DECLINE_REASONS = ["declined", "funds", "expired_card", "wrong_data", "authentication", "voucher_expired", "other"] as const;
export type DeclineReason = (typeof DECLINE_REASONS)[number];

/** People (not attempts) who reached the payment step. Always event-wide. */
export interface EventInsightsCheckout {
  started: number;
  paid: number;
  /** Unpaid people holding a voucher that can still be paid. */
  voucher_open: number;
  /** Unpaid, nothing pending. */
  not_finished: number;
  failures: Array<{ reason: DeclineReason; count: number }>;
}

export interface EventInsightsVisits {
  /** Event-local day (YYYY-MM-DD) of the first counted visit; null = nothing counted yet. */
  since: string | null;
  total: number;
  daily: Array<{ date: string; visits: number }>;
  sources: Array<{ source: VisitSource; visits: number }>;
  campaigns: Array<{ campaign: string; visits: number }>;
  /** Checkout people since the counter started, so the funnel compares the same period. */
  started_since: number;
  paid_since: number;
}

/** 5-year bands; open-ended at both ends. */
export const AGE_BANDS = ["0-14", "15-19", "20-24", "25-29", "30-34", "35-39", "40-44", "45-49", "50-54", "55-59", "60-64", "65-69", "70+"] as const;

export function ageBand(age: number): string {
  if (age < 15) return "0-14";
  if (age >= 70) return "70+";
  const lo = Math.floor(age / 5) * 5;
  return `${lo}-${lo + 4}`;
}

const SIZE_ORDER = ["2", "4", "6", "8", "10", "12", "14", "16", "XXS", "XS", "S", "M", "L", "XL", "XXL", "XXXL"];

/** "Dama M" → { cut: "Dama", size: "M" }; null when no size can be read. */
export function parseShirt(raw: string | null | undefined): { cut: string; size: string } | null {
  const text = String(raw ?? "").replace(/[()/:,·-]+/g, " ").replace(/\s+/g, " ").trim();
  if (!text) return null;
  const words = text.split(" ");
  const norm = (w: string) => {
    const u = placeKey(w).toUpperCase();
    const map: Record<string, string> = { CH: "S", CHICA: "S", CHICO: "S", MEDIANA: "M", MEDIANO: "M", GRANDE: "L", G: "L", EG: "XL", EXG: "XL", "2XL": "XXL", "3XL": "XXXL", XCH: "XS", ECH: "XS" };
    return map[u] ?? u;
  };
  const at = words.map(norm).findIndex((w) => SIZE_ORDER.includes(w));
  if (at < 0) return null;
  const cut = words.filter((w, i) => i !== at && !/^(talla|size)$/i.test(w)).join(" ").trim();
  return { cut: cut ? cut[0].toUpperCase() + cut.slice(1).toLowerCase() : "", size: norm(words[at]) };
}

/** Which form fields feed Estadísticas (by key or label). */
export function classifyInsightsField(f: { field_key: string; label: string }): "country" | "shirt" | "blood" | null {
  for (const raw of [f.field_key.replace(/_/g, " "), f.label]) {
    const k = placeKey(raw).replace(/[¿?:]/g, "").trim();
    if (/^(pais|country)( (de )?(procedencia|residencia|origen))?$/.test(k)) return "country";
    if (/playera|camiseta|jersey|shirt/.test(k) || /^talla$/.test(k)) return "shirt";
    if (/(tipo|grupo).*(sangre|sanguineo)|blood type/.test(k)) return "blood";
  }
  return null;
}

/** Processor failure code → plain reason. null = the runner only switched method or restarted. */
export function declineReason(code: string | null): DeclineReason | null {
  const c = String(code ?? "");
  if (/^superseded|^stage_closed/.test(c)) return null;
  if (/insufficient_funds/.test(c)) return "funds";
  if (/expired_card/.test(c)) return "expired_card";
  if (/cvc|incorrect_number|invalid_number|expiry/.test(c)) return "wrong_data";
  if (/authentication/.test(c)) return "authentication";
  if (/^canceled_/.test(c)) return "voucher_expired";
  if (/declin|do_not_honor/.test(c)) return "declined";
  return "other";
}

const DAY = 86_400_000;
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const round1 = (n: number) => Math.round(n * 10) / 10;

function hourWeekday(instant: Date, timeZone: string): { hour: number; weekday: number } {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, hour: "2-digit", hourCycle: "h23", weekday: "short" }).formatToParts(instant);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return { hour: Number(get("hour")) % 24, weekday: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(get("weekday")) };
}

function count(map: Map<string, number>, key: string, by = 1) {
  map.set(key, (map.get(key) ?? 0) + by);
}
const ranked = (map: Map<string, number>, limit = Infinity): NamedCount[] =>
  [...map.entries()].map(([name, n]) => ({ name, count: n })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, limit);

export function buildEventInsights(input: {
  now: Date;
  event: { start_date: string; timezone: string; location_city: string | null; location_state: string | null };
  categories: InsightsCategory[];
  registrations: InsightsRegistration[];
  checkout: EventInsightsCheckout;
  visits: EventInsightsVisits;
  asked: { location: boolean; shirt: boolean; blood: boolean };
  sponsor_count: number;
  group?: string | null;
}): EventInsights {
  const { event, now } = input;
  const tz = event.timezone;
  const today = dayKeyInZone(now, tz);
  const cats = [...input.categories].sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
  const catById = new Map(cats.map((c) => [c.id, c]));
  const groupOf = (r: InsightsRegistration) => catById.get(r.category_id)?.group_key ?? "";

  // Distances keep the organizer's order everywhere, so a color always means the same distance.
  const groups = new Map<string, { key: string; label: string; count: number }>();
  for (const c of cats) if (!groups.has(c.group_key)) groups.set(c.group_key, { key: c.group_key, label: c.group_label, count: 0 });
  for (const r of input.registrations) if (r.confirmed) { const g = groups.get(groupOf(r)); if (g) g.count++; }

  const group = input.group && groups.has(input.group) ? input.group : null;
  const scoped = group ? input.registrations.filter((r) => groupOf(r) === group) : input.registrations;
  const people = scoped.filter((r) => r.confirmed);
  const shownGroups = [...groups.values()].filter((g) => !group || g.key === group);

  // ── time ──
  const perDay = new Map<string, { count: number; by: Record<string, number>; net: number }>();
  const dayOf = (iso: string) => dayKeyInZone(new Date(iso), tz);
  const bucket = (d: string) => {
    let b = perDay.get(d);
    if (!b) perDay.set(d, (b = { count: 0, by: {}, net: 0 }));
    return b;
  };
  const heatmap = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  for (const r of scoped) {
    const b = bucket(dayOf(r.created_at));
    b.net += r.net_cents;
    if (!r.confirmed) continue;
    b.count++;
    const g = groupOf(r);
    b.by[g] = (b.by[g] ?? 0) + 1;
    const { hour, weekday } = hourWeekday(new Date(r.created_at), tz);
    if (weekday >= 0) heatmap[weekday][hour]++;
  }
  const daily: EventInsights["daily"] = [];
  const first = [...perDay.keys()].sort()[0];
  if (first) {
    let cumulative = 0;
    for (let d = first; d <= today; d = addDays(d, 1)) {
      const b = perDay.get(d);
      cumulative += b?.count ?? 0;
      daily.push({ date: d, count: b?.count ?? 0, cumulative, by_group: b?.by ?? {}, net_cents: b?.net ?? 0 });
    }
  }
  const sum = (list: Array<{ count: number }>) => list.reduce((s, d) => s + d.count, 0);
  const best = daily.reduce<{ date: string; count: number } | null>((m, d) => (d.count > (m?.count ?? 0) ? { date: d.date, count: d.count } : m), null);

  const changes = new Map<string, string>();
  for (const c of cats) {
    if (!c.stage || !c.opens_at || (group && c.group_key !== group)) continue;
    const d = dayOf(c.opens_at);
    if (first && d > first && d <= today && !changes.has(d)) changes.set(d, c.stage);
  }
  const stage_changes = [...changes.entries()].map(([date, label]) => ({ date, label })).sort((a, b) => (a.date < b.date ? -1 : 1));
  const last = stage_changes[stage_changes.length - 1];
  let stage_effect: EventInsights["stage_effect"] = null;
  if (last) {
    // Whole days only: today is still running.
    const before = daily.filter((d) => d.date < last.date).slice(-7);
    const after = daily.filter((d) => d.date >= last.date && d.date < today).slice(0, 7);
    if (before.length > 0 && after.length > 0) {
      stage_effect = { label: last.label, date: last.date, before_per_day: round1(sum(before) / before.length), after_per_day: round1(sum(after) / after.length) };
    }
  }

  // ── distance × stage ──
  const by_group = shownGroups.map((g) => ({
    ...g,
    stages: cats.filter((c) => c.group_key === g.key).map((c) => ({
      label: c.stage,
      price_cents: c.price_cents,
      count: people.filter((r) => r.category_id === c.id).length,
    })),
  }));

  // ── who ──
  const bands = new Map(AGE_BANDS.map((k) => [k as string, { key: k as string, female: 0, male: 0, other: 0 }]));
  const gender = { female: 0, male: 0, other: 0 };
  let ageSum = 0;
  let ageN = 0;
  const states = new Map<string, number>();
  const foreign = new Map<string, number>();
  const cities = new Map<string, number>();
  let unidentified = 0;
  let localN = 0;
  let visitors = 0;
  const home = resolveState({ state: event.location_state, city: event.location_city });
  const orders = new Map<number, number>();
  const shirts = new Map<string, number>();
  let shirtUnknown = 0;
  const blood = new Map<string, number>();
  const checkHours = new Map<number, number>();
  let checked = 0;

  for (const r of people) {
    const g = r.gender === "female" || r.gender === "male" ? r.gender : "other";
    gender[g]++;
    let age = r.date_of_birth ? ageOn(r.date_of_birth, event.start_date) : null;
    if (age == null && r.age_text) {
      const n = Number.parseInt(r.age_text.replace(/\D+/g, ""), 10);
      if (n > 0 && n < 110) age = n;
    }
    if (age != null) {
      bands.get(ageBand(age))![g]++;
      ageSum += age;
      ageN++;
    }

    const place = resolveState(r);
    if (place.kind === "state") {
      count(states, place.state.code);
      if (home.kind === "state") place.state.code === home.state.code ? localN++ : visitors++;
    } else if (place.kind === "foreign") {
      count(foreign, place.country);
      visitors++;
    } else unidentified++;
    const city = resolveCity(r.city, place);
    if (city) count(cities, city);

    if (r.order_id) orders.set(r.order_id, (orders.get(r.order_id) ?? 0) + 1);
    const s = parseShirt(r.shirt);
    if (s) count(shirts, `${s.cut}|${s.size}`);
    else shirtUnknown++;
    const bt = String(r.blood ?? "").trim();
    if (bt) count(blood, bt);
    if (r.checked_in_at) {
      checked++;
      const { hour } = hourWeekday(new Date(r.checked_in_at), tz);
      checkHours.set(hour, (checkHours.get(hour) ?? 0) + 1);
    }
  }
  const pyramid = [...bands.values()];
  const filled = pyramid.map((b) => b.female + b.male + b.other > 0);
  const party = { solo: 0, pair: 0, group: 0, orders: 0 };
  for (const n of orders.values()) {
    if (n === 1) party.solo += 1;
    else {
      party.orders++;
      if (n === 2) party.pair += 2;
      else party.group += n;
    }
  }
  party.solo += people.filter((r) => !r.order_id).length;

  const cells = [...shirts.entries()].map(([k, n]) => {
    const [cut, size] = k.split("|");
    return { cut, size, count: n };
  });
  const cutTotals = new Map<string, number>();
  for (const c of cells) count(cutTotals, c.cut, c.count);

  // ── money ──
  const methods = new Map<string, { method: string; count: number; paid_cents: number }>();
  const netByGroup = new Map<string, number>();
  const money = { paid_cents: 0, refunded_cents: 0, fees_cents: 0, net_cents: 0 };
  for (const r of scoped) {
    money.paid_cents += r.paid_cents;
    money.refunded_cents += r.refunded_cents;
    money.fees_cents += r.fees_cents;
    money.net_cents += r.net_cents;
    count(netByGroup, groupOf(r), r.net_cents);
    if (r.paid_cents > 0) {
      const key = r.method ?? "other";
      const m = methods.get(key) ?? { method: key, count: 0, paid_cents: 0 };
      m.count++;
      m.paid_cents += r.paid_cents;
      methods.set(key, m);
    }
  }

  const last7 = daily.slice(-7);
  return {
    generated_at: now.toISOString(),
    timezone: tz,
    today,
    start_date: event.start_date,
    group,
    groups: [...groups.values()],
    totals: {
      confirmed: people.length,
      today: daily[daily.length - 1]?.count ?? 0,
      last7: sum(last7),
      prev7: sum(daily.slice(-14, -7)),
      avg_day: daily.length > 0 ? round1(people.length / daily.length) : 0,
      best_day: best,
    },
    daily,
    stage_changes,
    stage_effect,
    heatmap,
    by_group,
    pyramid: filled.includes(true) ? pyramid.slice(filled.indexOf(true), filled.lastIndexOf(true) + 1) : [],
    gender,
    average_age: ageN > 0 ? round1(ageSum / ageN) : null,
    age_unknown: people.length - ageN,
    states: MEXICO_STATES.filter((s) => states.has(s.code))
      .map((s) => ({ code: s.code, name: s.name, count: states.get(s.code)! }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    foreign: ranked(foreign),
    location_unidentified: unidentified,
    location_asked: input.asked.location,
    cities: ranked(cities, 10),
    local: home.kind === "state" && localN + visitors > 0 ? { local: localN, visitors } : null,
    party,
    money: {
      ...money,
      by_group: shownGroups.map((g) => ({ key: g.key, label: g.label, net_cents: netByGroup.get(g.key) ?? 0 })),
      by_method: [...methods.values()].sort((a, b) => b.paid_cents - a.paid_cents),
    },
    checkout: input.checkout,
    shirts: {
      asked: input.asked.shirt || cells.length > 0,
      cuts: ranked(cutTotals).map((c) => c.name),
      sizes: SIZE_ORDER.filter((s) => cells.some((c) => c.size === s)),
      cells,
      unknown: shirtUnknown,
    },
    blood: { asked: input.asked.blood, types: ranked(blood) },
    checkin: { checked, total: people.length, by_hour: [...checkHours.entries()].sort((a, b) => a[0] - b[0]).map(([hour, n]) => ({ hour, count: n })) },
    visits: input.visits,
    sponsor_count: input.sponsor_count,
  };
}
