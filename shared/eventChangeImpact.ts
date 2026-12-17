/**
 * Published-event change impact — pure rules shared by the server (enforcement + audit + emails)
 * and the client (modal copy). Datetimes are the UTC digits the `events` / `event_categories`
 * DATETIME columns store ("YYYY-MM-DD HH:MM:SS"); display code converts to the event timezone.
 */
import { evaluateCategoryEligibility } from "./categoryEligibility.js";

export type EventChangeKind =
  | "datetime"
  | "text"
  | "sport"
  | "coords"
  | "money"
  | "number"
  | "gender"
  | "boolean";

export type EventChangeField =
  | "title"
  | "sport_type_id"
  | "start_date"
  | "end_date"
  | "location_name"
  | "location_city"
  | "location_state"
  | "location_coords"
  | "registration_opens_at"
  | "registration_closes_at"
  | "category_name"
  | "category_price_cents"
  | "category_min_age"
  | "category_max_age"
  | "category_gender_restriction"
  | "category_distance_km"
  | "category_registration_opens_at"
  | "category_registration_closes_at"
  | "category_is_active"
  | "category_deleted";

export interface EventChange {
  field: EventChangeField;
  kind: EventChangeKind;
  old: string | null;
  new: string | null;
  category_id?: number;
  category_name?: string;
}

export type ChangeBlockCode =
  | "category_has_registrants"
  | "category_rules_exclude_registrants"
  | "category_price_has_sales"
  | "event_start_in_past"
  | "event_start_before_registration_close"
  | "event_start_before_category_close"
  | "event_start_excludes_registrants";

export interface ChangeBlock {
  code: ChangeBlockCode;
  category_id?: number;
  category_name?: string;
  /** Registrants affected by the rule (ineligible athletes / sales). */
  count?: number;
  /** Conflicting datetime (UTC digits), e.g. the registration close the new start precedes. */
  at?: string | null;
}

export interface EventChangeSnapshot {
  title: string;
  sport_type_id: number;
  start_date: string | null;
  end_date: string | null;
  registration_opens_at: string | null;
  registration_closes_at: string | null;
  location_name: string | null;
  location_city: string | null;
  location_state: string | null;
  location_lat: number | null;
  location_lng: number | null;
}

export interface CategoryChangeSnapshot {
  id: number;
  name: string;
  price_cents: number;
  min_age: number | null;
  max_age: number | null;
  gender_restriction: string | null;
  distance_km: number | null;
  is_active: boolean;
  registration_opens_at: string | null;
  registration_closes_at: string | null;
}

/** Proposed category edit (PATCH body subset). `undefined` = untouched. */
export interface CategoryChangePatch {
  name?: string | null;
  price_cents?: number | null;
  min_age?: number | null;
  max_age?: number | null;
  gender_restriction?: string | null;
  distance_km?: number | null;
  is_active?: boolean | null;
  registration_opens_at?: string | null;
  registration_closes_at?: string | null;
}

export interface ChangeRegistrant {
  registration_id: number;
  athlete_id: number;
  category_id: number;
  status: "confirmed" | "pending_payment";
  first_name: string;
  last_name: string;
  date_of_birth: string | Date | null;
  gender: string | null;
}

export interface AffectedSummary {
  confirmed: number;
  pending: number;
  /** Distinct confirmed athletes (one email each). */
  confirmed_athletes: number;
  sample: string[];
  more: number;
}

export const AFFECTED_SAMPLE_SIZE = 20;

/** Changes that move athletes physically (when / where): notify by default. */
const NOTIFY_BY_DEFAULT: ReadonlySet<EventChangeField> = new Set([
  "start_date",
  "end_date",
  "location_name",
  "location_city",
  "location_state",
  "location_coords",
]);

export function defaultNotifyAthletes(changes: EventChange[]): boolean {
  return changes.some((c) => NOTIFY_BY_DEFAULT.has(c.field));
}

/** "2026-02-14T13:00:00.000Z" | Date | "2026-02-14 13:00:00" → "2026-02-14 13:00:00" (UTC digits). */
export function normalizeChangeDateTime(value: unknown): string | null {
  if (value == null || value === "") return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return value.toISOString().slice(0, 19).replace("T", " ");
  }
  const raw = String(value).trim().replace("T", " ").slice(0, 19);
  if (!/^\d{4}-\d{2}-\d{2}/.test(raw)) return null;
  return raw.length === 16 ? `${raw}:00` : raw.length === 10 ? `${raw} 00:00:00` : raw;
}

/** Minute precision: pickers drop seconds, a stored "…:59:59" must not read as a change. */
function sameMinute(a: string | null, b: string | null): boolean {
  return (a ?? "").slice(0, 16) === (b ?? "").slice(0, 16);
}

function textOrNull(v: unknown): string | null {
  if (v == null) return null;
  const s = String(v).trim();
  return s ? s : null;
}

function numOrNull(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function coordsLabel(lat: number | null, lng: number | null): string | null {
  return lat == null || lng == null ? null : `${lat.toFixed(6)},${lng.toFixed(6)}`;
}

/** Fields of a published event that matter to registered athletes, old → new. */
export function diffEventSnapshot(
  prev: EventChangeSnapshot,
  next: EventChangeSnapshot,
): EventChange[] {
  const out: EventChange[] = [];
  const text = (field: EventChangeField, a: unknown, b: unknown) => {
    const o = textOrNull(a);
    const n = textOrNull(b);
    if ((o ?? "") !== (n ?? "")) out.push({ field, kind: "text", old: o, new: n });
  };
  const dt = (field: EventChangeField, a: unknown, b: unknown) => {
    const o = normalizeChangeDateTime(a);
    const n = normalizeChangeDateTime(b);
    if (!sameMinute(o, n)) out.push({ field, kind: "datetime", old: o, new: n });
  };
  text("title", prev.title, next.title);
  if (Number(prev.sport_type_id) !== Number(next.sport_type_id)) {
    out.push({
      field: "sport_type_id",
      kind: "sport",
      old: String(prev.sport_type_id),
      new: String(next.sport_type_id),
    });
  }
  dt("start_date", prev.start_date, next.start_date);
  dt("end_date", prev.end_date, next.end_date);
  text("location_name", prev.location_name, next.location_name);
  text("location_city", prev.location_city, next.location_city);
  text("location_state", prev.location_state, next.location_state);
  const oLat = numOrNull(prev.location_lat);
  const oLng = numOrNull(prev.location_lng);
  const nLat = numOrNull(next.location_lat);
  const nLng = numOrNull(next.location_lng);
  const coordsMoved =
    (oLat == null) !== (nLat == null) ||
    (oLng == null) !== (nLng == null) ||
    (oLat != null && nLat != null && Math.abs(oLat - nLat) > 1e-6) ||
    (oLng != null && nLng != null && Math.abs(oLng - nLng) > 1e-6);
  if (coordsMoved) {
    out.push({
      field: "location_coords",
      kind: "coords",
      old: coordsLabel(oLat, oLng),
      new: coordsLabel(nLat, nLng),
    });
  }
  dt("registration_opens_at", prev.registration_opens_at, next.registration_opens_at);
  dt("registration_closes_at", prev.registration_closes_at, next.registration_closes_at);
  return out;
}

/** Category edit / delete, old → new (only fields the patch actually changes). */
export function diffCategoryPatch(
  cat: CategoryChangeSnapshot,
  patch: CategoryChangePatch,
  isDelete: boolean,
): EventChange[] {
  const base = { category_id: cat.id, category_name: cat.name };
  if (isDelete) {
    return [{ ...base, field: "category_deleted", kind: "text", old: cat.name, new: null }];
  }
  const out: EventChange[] = [];
  const push = (
    field: EventChangeField,
    kind: EventChangeKind,
    o: string | null,
    n: string | null,
  ) => {
    if ((o ?? "") !== (n ?? "")) out.push({ ...base, field, kind, old: o, new: n });
  };
  if (patch.name !== undefined && patch.name !== null) {
    push("category_name", "text", cat.name, textOrNull(patch.name));
  }
  if (patch.price_cents !== undefined && patch.price_cents !== null) {
    push("category_price_cents", "money", String(cat.price_cents), String(Math.round(Number(patch.price_cents))));
  }
  const numStr = (v: unknown) => {
    const n = numOrNull(v);
    return n == null ? null : String(n);
  };
  if (patch.min_age !== undefined) push("category_min_age", "number", numStr(cat.min_age), numStr(patch.min_age));
  if (patch.max_age !== undefined) push("category_max_age", "number", numStr(cat.max_age), numStr(patch.max_age));
  if (patch.gender_restriction !== undefined && patch.gender_restriction !== null) {
    push("category_gender_restriction", "gender", cat.gender_restriction ?? "any", String(patch.gender_restriction));
  }
  if (patch.distance_km !== undefined) {
    const o = numOrNull(cat.distance_km);
    const n = numOrNull(patch.distance_km);
    if ((o == null) !== (n == null) || (o != null && n != null && Math.abs(o - n) > 0.001)) {
      out.push({ ...base, field: "category_distance_km", kind: "number", old: o == null ? null : String(o), new: n == null ? null : String(n) });
    }
  }
  if (patch.is_active !== undefined && patch.is_active !== null && Boolean(patch.is_active) !== cat.is_active) {
    push("category_is_active", "boolean", cat.is_active ? "1" : "0", patch.is_active ? "1" : "0");
  }
  for (const key of ["registration_opens_at", "registration_closes_at"] as const) {
    if (patch[key] === undefined) continue;
    const o = normalizeChangeDateTime(cat[key]);
    const n = normalizeChangeDateTime(patch[key]);
    if (!sameMinute(o, n)) {
      out.push({ ...base, field: `category_${key}`, kind: "datetime", old: o, new: n });
    }
  }
  return out;
}

export function summarizeAffected(
  registrants: ChangeRegistrant[],
  categoryId?: number,
): AffectedSummary {
  const scoped = categoryId == null ? registrants : registrants.filter((r) => r.category_id === categoryId);
  const confirmed = scoped.filter((r) => r.status === "confirmed");
  const names = confirmed
    .map((r) => `${r.first_name ?? ""} ${r.last_name ?? ""}`.trim())
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, "es"));
  const sample = names.slice(0, AFFECTED_SAMPLE_SIZE);
  return {
    confirmed: confirmed.length,
    pending: scoped.length - confirmed.length,
    confirmed_athletes: new Set(confirmed.map((r) => r.athlete_id)).size,
    sample,
    more: Math.max(0, names.length - sample.length),
  };
}

type Restriction = { min_age: number | null; max_age: number | null; gender_restriction: string | null };

/**
 * Confirmed registrants that are eligible under (`before`, `beforeRef`) but would not be under
 * (`after`, `afterRef`). Missing profile data (no DOB / gender) never counts: it was not verifiable
 * before either, so it cannot be "made" ineligible by the edit.
 */
export function countNewlyIneligible(
  registrants: ChangeRegistrant[],
  before: Restriction,
  beforeRef: string,
  after: Restriction,
  afterRef: string,
): number {
  let count = 0;
  for (const r of registrants) {
    if (r.status !== "confirmed") continue;
    const athlete = { date_of_birth: r.date_of_birth, gender: r.gender };
    const was = evaluateCategoryEligibility(before, athlete, beforeRef);
    if (!was.eligible) continue;
    const now = evaluateCategoryEligibility(after, athlete, afterRef);
    if (now.eligible === false && now.reason !== "missing_profile") count += 1;
  }
  return count;
}

export interface EventBlockInput {
  prev: EventChangeSnapshot;
  next: EventChangeSnapshot;
  categories: CategoryChangeSnapshot[];
  registrants: ChangeRegistrant[];
  /** UTC digits "YYYY-MM-DD HH:MM:SS" */
  nowUtc: string;
}

/** Rule (d) + start-date age shift. Only enforced when the event has confirmed registrations. */
export function evaluateEventChangeBlocks(input: EventBlockInput): ChangeBlock[] {
  const { prev, next, categories, registrants, nowUtc } = input;
  if (!registrants.some((r) => r.status === "confirmed")) return [];
  const blocks: ChangeBlock[] = [];
  const oldStart = normalizeChangeDateTime(prev.start_date);
  const newStart = normalizeChangeDateTime(next.start_date);
  const startChanged = !sameMinute(oldStart, newStart);
  const closeChanged = !sameMinute(
    normalizeChangeDateTime(prev.registration_closes_at),
    normalizeChangeDateTime(next.registration_closes_at),
  );
  if (!newStart) return blocks;
  if (startChanged && newStart < nowUtc) {
    blocks.push({ code: "event_start_in_past", at: newStart });
  }
  const regClose = normalizeChangeDateTime(next.registration_closes_at);
  if ((startChanged || closeChanged) && regClose && newStart < regClose) {
    blocks.push({ code: "event_start_before_registration_close", at: regClose });
  }
  if (startChanged) {
    for (const c of categories) {
      const close = normalizeChangeDateTime(c.registration_closes_at);
      if (c.is_active && close && newStart < close) {
        blocks.push({
          code: "event_start_before_category_close",
          category_id: c.id,
          category_name: c.name,
          at: close,
        });
      }
    }
    if (oldStart) {
      for (const c of categories) {
        const restr = { min_age: c.min_age, max_age: c.max_age, gender_restriction: c.gender_restriction };
        if (restr.min_age == null && restr.max_age == null) continue;
        const count = countNewlyIneligible(
          registrants.filter((r) => r.category_id === c.id),
          restr,
          oldStart,
          restr,
          newStart,
        );
        if (count > 0) {
          blocks.push({ code: "event_start_excludes_registrants", category_id: c.id, category_name: c.name, count });
        }
      }
    }
  }
  return blocks;
}

export interface CategoryBlockInput {
  category: CategoryChangeSnapshot;
  patch: CategoryChangePatch;
  isDelete: boolean;
  /** Registrants of this category (confirmed + pending). */
  registrants: ChangeRegistrant[];
  /** Event start (UTC digits): the age reference date used at checkout. */
  eventStart: string;
}

/** Rules (a)–(c) for one category of a published event. */
export function evaluateCategoryChangeBlocks(input: CategoryBlockInput): ChangeBlock[] {
  const { category: c, patch, isDelete, registrants, eventStart } = input;
  const base = { category_id: c.id, category_name: c.name };
  const confirmed = registrants.filter((r) => r.status === "confirmed").length;
  const blocks: ChangeBlock[] = [];
  const deactivating = isDelete || (patch.is_active != null && !patch.is_active && c.is_active);
  if (deactivating && confirmed > 0) {
    blocks.push({ ...base, code: "category_has_registrants", count: confirmed });
  }
  if (isDelete) return blocks;
  if (
    patch.price_cents != null &&
    Math.round(Number(patch.price_cents)) !== Number(c.price_cents) &&
    registrants.length > 0
  ) {
    blocks.push({ ...base, code: "category_price_has_sales", count: registrants.length });
  }
  const before = { min_age: c.min_age, max_age: c.max_age, gender_restriction: c.gender_restriction };
  const after = {
    min_age: patch.min_age !== undefined ? numOrNull(patch.min_age) : c.min_age,
    max_age: patch.max_age !== undefined ? numOrNull(patch.max_age) : c.max_age,
    gender_restriction:
      patch.gender_restriction != null ? String(patch.gender_restriction) : c.gender_restriction,
  };
  const rulesChanged =
    after.min_age !== before.min_age ||
    after.max_age !== before.max_age ||
    (after.gender_restriction ?? "any") !== (before.gender_restriction ?? "any");
  if (rulesChanged && confirmed > 0) {
    const count = countNewlyIneligible(registrants, before, eventStart, after, eventStart);
    if (count > 0) blocks.push({ ...base, code: "category_rules_exclude_registrants", count });
  }
  return blocks;
}

/** UTC digits for "now". */
export function nowUtcDigits(now: Date = new Date()): string {
  return now.toISOString().slice(0, 19).replace("T", " ");
}
