import { resolveCity, resolveState } from "./mexicoPlaces.js";

/**
 * "Comunidad" block of the event Resumen: who is running (gender, age groups),
 * where they come from (state / city, local vs visitors) and teams / groups.
 * Built from confirmed registrations; aggregates only (no personal data leaves the server).
 */

export type CommunityGender = "female" | "male" | "other" | "unknown";

export const AGE_GROUPS = ["u18", "18_29", "30_39", "40_49", "50_59", "60_plus"] as const;
export type AgeGroupKey = (typeof AGE_GROUPS)[number];

export interface CommunityRow {
  gender: string | null;
  date_of_birth: string | null;
  /** Age typed in a form field ("Edad"), used when there is no birth date. */
  age_text: string | null;
  profile_city: string | null;
  form_city: string | null;
  form_state: string | null;
  team: string | null;
  order_id: number | null;
}

export interface CommunityCount {
  name: string;
  count: number;
}

export interface EventCommunitySummary {
  total: number;
  gender: Record<CommunityGender, number>;
  age_groups: Array<{ key: AgeGroupKey; count: number }>;
  age_unknown: number;
  average_age: number | null;
  top_states: CommunityCount[];
  top_cities: CommunityCount[];
  local_count: number;
  visitor_count: number;
  location_unknown: number;
  teams: CommunityCount[];
  runners_in_teams: number;
  group_orders: number;
  runners_in_groups: number;
}

const ALIASES: Record<string, string> = {
  cdmx: "Ciudad de México",
  df: "Ciudad de México",
  "d.f.": "Ciudad de México",
  "ciudad de mexico": "Ciudad de México",
  "mexico city": "Ciudad de México",
  edomex: "Estado de México",
  "edo mex": "Estado de México",
  "edo. mex": "Estado de México",
  "edo. mex.": "Estado de México",
  "estado de mexico": "Estado de México",
  qroo: "Quintana Roo",
  "q roo": "Quintana Roo",
  "q. roo": "Quintana Roo",
  "q.roo": "Quintana Roo",
  "quintana roo": "Quintana Roo",
  nl: "Nuevo León",
  "nuevo leon": "Nuevo León",
  yucatan: "Yucatán",
  michoacan: "Michoacán",
  queretaro: "Querétaro",
  "san luis potosi": "San Luis Potosí",
  "cancun": "Cancún",
  "merida": "Mérida",
};

/** Lowercase, accents and extra spaces removed: the grouping key for a place / team name. */
export function placeKey(raw: string | null | undefined): string {
  return String(raw ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function titleCase(s: string): string {
  return s
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(^|[\s-])(\p{L})/gu, (_m, sep: string, ch: string) => sep + ch.toUpperCase())
    .replace(/\b(De|Del|La|Las|Los|Y)\b/g, (w) => w.toLowerCase())
    .replace(/^./, (c) => c.toUpperCase());
}

/** Canonical display name for a typed place, or null when empty / not a place ("n/a", "-"). */
export function canonicalPlace(
  raw: string | null | undefined,
  kind: "state" | "city" | "other" = "other",
): { key: string; label: string } | null {
  const key = placeKey(raw).replace(/[.,]+$/, "").trim();
  if (!key || /^(n\/?a|na|ninguno|ninguna|no|-+|\.+|x)$/.test(key)) return null;
  // As a state, "México" means Estado de México (CDMX is written as such).
  const alias = kind === "state" && (key === "mexico" || key === "edo de mexico") ? "Estado de México" : ALIASES[key];
  if (alias) return { key: placeKey(alias), label: alias };
  return { key, label: titleCase(String(raw)) };
}

/** Whole years between birth date and the race date. */
export function ageOn(dateOfBirth: string, onDate: string): number | null {
  const b = new Date(`${dateOfBirth.slice(0, 10)}T00:00:00Z`);
  const d = new Date(`${onDate.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(b.getTime()) || Number.isNaN(d.getTime())) return null;
  let age = d.getUTCFullYear() - b.getUTCFullYear();
  const m = d.getUTCMonth() - b.getUTCMonth();
  if (m < 0 || (m === 0 && d.getUTCDate() < b.getUTCDate())) age--;
  return age >= 0 && age < 110 ? age : null;
}

export function ageGroup(age: number): AgeGroupKey {
  if (age < 18) return "u18";
  if (age < 30) return "18_29";
  if (age < 40) return "30_39";
  if (age < 50) return "40_49";
  if (age < 60) return "50_59";
  return "60_plus";
}

function top(map: Map<string, { label: string; count: number }>, limit: number): CommunityCount[] {
  return [...map.values()]
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, limit)
    .map(({ label, count }) => ({ name: label, count }));
}

function bump(map: Map<string, { label: string; count: number }>, place: { key: string; label: string }) {
  const cur = map.get(place.key);
  if (cur) cur.count += 1;
  else map.set(place.key, { label: place.label, count: 1 });
}

export function buildEventCommunitySummary(
  rows: CommunityRow[],
  event: { start_date: string; location_city?: string | null; location_state?: string | null },
): EventCommunitySummary {
  const gender: Record<CommunityGender, number> = { female: 0, male: 0, other: 0, unknown: 0 };
  const ages = new Map<AgeGroupKey, number>(AGE_GROUPS.map((k) => [k, 0]));
  let ageSum = 0;
  let ageN = 0;
  const states = new Map<string, { label: string; count: number }>();
  const cities = new Map<string, { label: string; count: number }>();
  const teams = new Map<string, { label: string; count: number }>();
  const orders = new Map<number, number>();
  let local = 0;
  let visitors = 0;
  let unknownPlace = 0;
  let inTeams = 0;
  const eventState = canonicalPlace(event.location_state, "state");
  const eventCity = canonicalPlace(event.location_city, "city");

  for (const r of rows) {
    const g = r.gender === "female" || r.gender === "male" ? r.gender : r.gender === "other" ? "other" : "unknown";
    gender[g] += 1;

    let age = r.date_of_birth ? ageOn(String(r.date_of_birth), event.start_date) : null;
    if (age == null && r.age_text) {
      const n = Number.parseInt(String(r.age_text).replace(/\D+/g, ""), 10);
      if (Number.isFinite(n) && n > 0 && n < 110) age = n;
    }
    if (age != null) {
      ages.set(ageGroup(age), (ages.get(ageGroup(age)) ?? 0) + 1);
      ageSum += age;
      ageN += 1;
    }

    // Same official-state matching as Estadísticas; anything it can't place keeps its typed name.
    const typedCity = canonicalPlace(r.form_city, "city") ? r.form_city : r.profile_city;
    const resolved = resolveState({ state: r.form_state, city: typedCity });
    const state = canonicalPlace(r.form_state, "state")
      ? canonicalPlace(resolved.kind === "state" ? resolved.state.name : resolved.kind === "foreign" ? resolved.country : r.form_state, "state")
      : null;
    const city = canonicalPlace(resolveCity(typedCity, resolved) ?? typedCity, "city");
    if (state) bump(states, state);
    if (city) bump(cities, city);
    if (state && eventState) {
      if (state.key === eventState.key) local++;
      else visitors++;
    } else if (city && eventCity) {
      if (city.key === eventCity.key) local++;
      else visitors++;
    } else {
      unknownPlace++;
    }

    const team = canonicalPlace(r.team);
    if (team) {
      bump(teams, team);
      inTeams++;
    }
    if (r.order_id) orders.set(r.order_id, (orders.get(r.order_id) ?? 0) + 1);
  }

  const groupOrders = [...orders.values()].filter((n) => n > 1);
  return {
    total: rows.length,
    gender,
    age_groups: AGE_GROUPS.map((key) => ({ key, count: ages.get(key) ?? 0 })),
    age_unknown: rows.length - ageN,
    average_age: ageN > 0 ? Math.round((ageSum / ageN) * 10) / 10 : null,
    top_states: top(states, 6),
    top_cities: top(cities, 6),
    local_count: local,
    visitor_count: visitors,
    location_unknown: unknownPlace,
    teams: top(teams, 6),
    runners_in_teams: inTeams,
    group_orders: groupOrders.length,
    runners_in_groups: groupOrders.reduce((s, n) => s + n, 0),
  };
}

/** Which custom form fields hold the runner's city / state / age / team (by key or label). */
export function classifyCommunityField(field: { field_key: string; label: string }): "city" | "state" | "age" | "team" | null {
  for (const raw of [field.field_key.replace(/_/g, " "), field.label]) {
    const k = placeKey(raw).replace(/[¿?:]/g, "").trim();
    if (/nacimiento|birth/.test(k)) continue;
    if (/^(ciudad|city|municipio)( (de )?(procedencia|residencia|origen))?$/.test(k)) return "city";
    if (/^(estado|state|entidad)( (de )?(procedencia|residencia|origen))?$/.test(k)) return "state";
    if (/^(edad|age)$/.test(k)) return "age";
    if (/^(club|equipo|team|club o equipo|equipo o club|club\/equipo|equipo\/club|club deportivo|nombre del (club|equipo))$/.test(k)) return "team";
  }
  return null;
}
