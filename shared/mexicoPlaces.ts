/**
 * Turns freely typed places ("q.r.", "Quintanarro", "méxico" + "Toluca") into official Mexican
 * states and main cities, for charts only: the runner's own answer is never modified.
 * Anything that can't be told for sure stays unidentified instead of being guessed.
 */

export interface MexicoState {
  /** ISO 3166-2:MX code without the "MX-" prefix. */
  code: string;
  name: string;
  /** Position in the tile map (each state is one equal tile, roughly where it is in Mexico). */
  col: number;
  row: number;
  aliases: string[];
}

const S = (code: string, name: string, col: number, row: number, ...aliases: string[]): MexicoState => ({ code, name, col, row, aliases });

export const MEXICO_STATES: MexicoState[] = [
  S("BCN", "Baja California", 0, 0, "bc", "baja california norte"),
  S("SON", "Sonora", 1, 0, "son"),
  S("CHH", "Chihuahua", 2, 0, "chih", "chi"),
  S("COA", "Coahuila", 3, 0, "coah", "coahuila de zaragoza"),
  S("BCS", "Baja California Sur", 0, 1),
  S("SIN", "Sinaloa", 1, 1),
  S("DUR", "Durango", 2, 1, "dgo"),
  S("ZAC", "Zacatecas", 3, 1),
  S("NLE", "Nuevo León", 4, 1, "nl"),
  S("TAM", "Tamaulipas", 5, 1, "tamps"),
  S("NAY", "Nayarit", 1, 2),
  S("AGU", "Aguascalientes", 3, 2, "ags"),
  S("SLP", "San Luis Potosí", 4, 2),
  S("JAL", "Jalisco", 2, 3),
  S("GUA", "Guanajuato", 3, 3, "gto"),
  S("QUE", "Querétaro", 4, 3, "qro", "queretaro de arteaga"),
  S("HID", "Hidalgo", 5, 3, "hgo"),
  S("VER", "Veracruz", 6, 3, "veracruz de ignacio de la llave"),
  S("YUC", "Yucatán", 9, 3),
  S("COL", "Colima", 1, 4),
  S("MIC", "Michoacán", 2, 4, "mich", "michoacan de ocampo"),
  S("MEX", "Estado de México", 3, 4, "edomex", "edo mex", "edo de mexico", "edo mexico", "edo de mex"),
  S("CMX", "Ciudad de México", 4, 4, "cdmx", "cmdx", "df", "distrito federal", "mexico city", "mexico df"),
  S("TLA", "Tlaxcala", 5, 4, "tlax"),
  S("PUE", "Puebla", 6, 4),
  S("TAB", "Tabasco", 7, 4),
  S("CAM", "Campeche", 8, 4, "camp"),
  S("ROO", "Quintana Roo", 9, 4, "qr", "qroo", "q roo", "quinta roo", "quintana"),
  S("GRO", "Guerrero", 3, 5),
  S("MOR", "Morelos", 4, 5),
  S("OAX", "Oaxaca", 6, 5),
  S("CHP", "Chiapas", 7, 5, "chis"),
];

/** Main cities / municipalities → state code. Label is the display name. */
const CITIES: Array<[string, string, ...string[]]> = [
  ["Tulum", "ROO", "tulum centro", "col tulum centro"], ["Playa del Carmen", "ROO"], ["Cancún", "ROO"], ["Chetumal", "ROO"],
  ["Cozumel", "ROO"], ["Puerto Morelos", "ROO"], ["Bacalar", "ROO"], ["Felipe Carrillo Puerto", "ROO"], ["Akumal", "ROO"],
  ["Puerto Aventuras", "ROO"], ["Solidaridad", "ROO"], ["Isla Mujeres", "ROO"],
  ["Mérida", "YUC"], ["Valladolid", "YUC"], ["Progreso", "YUC"], ["Tizimín", "YUC"], ["Ciudad del Carmen", "CAM"],
  ["Villahermosa", "TAB"], ["Comalcalco", "TAB"], ["Paraíso", "TAB"], ["Macuspana", "TAB"], ["Tenosique", "TAB"],
  ["Jonuta", "TAB"], ["Centla", "TAB"], ["Cárdenas", "TAB"], ["Cunduacán", "TAB"], ["Huimanguillo", "TAB"],
  ["Tuxtla Gutiérrez", "CHP"], ["San Cristóbal de las Casas", "CHP"], ["Tapachula", "CHP"], ["Palenque", "CHP"], ["Ocosingo", "CHP"],
  ["Comitán de Domínguez", "CHP", "comitan"], ["La Trinitaria", "CHP"], ["Pichucalco", "CHP"], ["Las Margaritas", "CHP", "margaritas"],
  ["Toluca", "MEX", "toluca de lerdo"], ["Tlalnepantla", "MEX", "tlalnepantla de baz"], ["Naucalpan", "MEX", "naucalpan de juarez"],
  ["Ecatepec", "MEX", "ecatepec de morelos"], ["Tecámac", "MEX"], ["Cuautitlán Izcalli", "MEX", "hacienda de cuautitlan"], ["Tultitlán", "MEX"],
  ["Nezahualcóyotl", "MEX", "neza", "ciudad nezahualcoyotl"], ["Atizapán de Zaragoza", "MEX", "atizapan"], ["Metepec", "MEX"], ["Texcoco", "MEX"],
  ["Ixtapaluca", "MEX"], ["Huixquilucan", "MEX"], ["Coacalco", "MEX", "coacalco de berriozabal"], ["Atlacomulco", "MEX"],
  ["Amanalco", "MEX", "pueblo amanalco de becerra", "amanalco de becerra"], ["Chimalhuacán", "MEX"],
  ["Iztapalapa", "CMX"], ["Coyoacán", "CMX"], ["Xochimilco", "CMX"], ["Tlalpan", "CMX"], ["Azcapotzalco", "CMX"], ["Iztacalco", "CMX"], ["Gustavo A. Madero", "CMX"],
  ["Pachuca de Soto", "HID", "pachuca"], ["Tulancingo", "HID"], ["Tula de Allende", "HID"], ["Cuernavaca", "MOR"], ["Cuautla", "MOR"], ["Jiutepec", "MOR"],
  ["Coatzacoalcos", "VER"], ["Xalapa", "VER", "jalapa"], ["Boca del Río", "VER"], ["Orizaba", "VER"], ["Poza Rica", "VER"], ["Minatitlán", "VER"],
  ["Tehuacán", "PUE"], ["Huajuapan de León", "OAX"], ["Salina Cruz", "OAX"], ["Puerto Escondido", "OAX"], ["Oaxaca de Juárez", "OAX"],
  ["Acapulco", "GRO", "acapulco de juarez"], ["Chilpancingo", "GRO"], ["Morelia", "MIC"], ["Uruapan", "MIC"], ["León", "GUA"], ["Irapuato", "GUA"], ["Celaya", "GUA"],
  ["Guadalajara", "JAL"], ["Zapopan", "JAL"], ["Tlaquepaque", "JAL", "san pedro tlaquepaque"], ["Tonalá", "JAL"], ["Puerto Vallarta", "JAL"],
  ["Monterrey", "NLE"], ["San Pedro Garza García", "NLE"], ["Apodaca", "NLE"], ["Saltillo", "COA"], ["Torreón", "COA"], ["Monclova", "COA"],
  ["Tampico", "TAM"], ["Reynosa", "TAM"], ["Matamoros", "TAM"], ["Ciudad Victoria", "TAM"], ["Culiacán", "SIN"], ["Mazatlán", "SIN"], ["Los Mochis", "SIN"],
  ["Hermosillo", "SON"], ["Ciudad Obregón", "SON"], ["Tijuana", "BCN"], ["Mexicali", "BCN"], ["Ensenada", "BCN"], ["Tecate", "BCN"], ["San Quintín", "BCN"],
  ["La Paz", "BCS"], ["Los Cabos", "BCS"], ["Cabo San Lucas", "BCS"], ["Ciudad Juárez", "CHH"], ["Tepic", "NAY"], ["Manzanillo", "COL"],
];

const FOREIGN_COUNTRIES: Array<[string, ...string[]]> = [
  ["Estados Unidos", "usa", "us", "eua", "eeuu", "ee uu", "united states", "united states of america"],
  ["Canadá", "canada"], ["Guatemala"], ["Belice", "belize"], ["Argentina"], ["Colombia"], ["Chile"], ["Perú"], ["Brasil", "brazil"],
  ["Cuba"], ["Costa Rica"], ["El Salvador"], ["Honduras"], ["Nicaragua"], ["Panamá"], ["Venezuela"], ["Ecuador"], ["Uruguay"], ["Bolivia"],
  ["España", "spain"], ["Francia", "france"], ["Italia", "italy"], ["Alemania", "germany"], ["Reino Unido", "united kingdom", "uk", "england"],
];

/** Lowercase, no accents, punctuation → space. */
function norm(raw: string | null | undefined): string {
  return String(raw ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}
const tight = (raw: string) => norm(raw).replace(/ /g, "");

/** Levenshtein distance, giving up (returns max + 1) once it exceeds `max`. */
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    if (Math.min(...cur) > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/** Exact match, else the single closest name within `max` typos (ties → nothing). */
function lookup<T>(index: Map<string, T>, raw: string, max: number, minLength: number): T | null {
  const key = tight(raw);
  if (!key) return null;
  const exact = index.get(key);
  if (exact) return exact;
  if (key.length < minLength) return null;
  let best: T | null = null;
  let bestD = max + 1;
  let tie = false;
  for (const [k, v] of index) {
    if (k.length < minLength) continue;
    const d = distance(key, k, max);
    if (d < bestD) {
      best = v;
      bestD = d;
      tie = false;
    } else if (d === bestD && d <= max && v !== best) tie = true;
  }
  return bestD <= max && !tie ? best : null;
}

const STATE_BY_CODE = new Map(MEXICO_STATES.map((s) => [s.code, s]));
const STATE_INDEX = new Map<string, MexicoState>();
for (const s of MEXICO_STATES) for (const a of [s.name, s.code, ...s.aliases]) STATE_INDEX.set(tight(a), s);
// "mex" / "mexico" may be the country, the state or the city: never matched on its own.
STATE_INDEX.delete("mex");

type City = { label: string; state: MexicoState };
const CITY_INDEX = new Map<string, City>();
for (const [label, code, ...aliases] of CITIES) {
  const city = { label, state: STATE_BY_CODE.get(code)! };
  for (const a of [label, ...aliases]) CITY_INDEX.set(tight(a), city);
}
const FOREIGN_INDEX = new Map<string, string>();
for (const [label, ...aliases] of FOREIGN_COUNTRIES) for (const a of [label, ...aliases]) FOREIGN_INDEX.set(tight(a), label);

const isAmbiguousMexico = (raw: string) => {
  const k = tight(raw);
  return k === "mex" || k === "mx" || (k.length >= 5 && k.length <= 7 && distance(k, "mexico", 1) <= 1);
};
const isEmpty = (raw: string | null | undefined) => /^(|n a|na|ninguno|ninguna|no|x)$/.test(norm(raw));

export type ResolvedPlace =
  | { kind: "state"; state: MexicoState }
  | { kind: "foreign"; country: string }
  | { kind: "unidentified" }
  | { kind: "empty" };

/** Official state from what was typed; the city only decides when the state alone is unclear. */
export function resolveState(input: { state?: string | null; city?: string | null; country?: string | null }): ResolvedPlace {
  const country = input.country ? FOREIGN_INDEX.get(tight(input.country)) : undefined;
  if (country) return { kind: "foreign", country };
  const state = input.state ?? "";
  const cityPart = String(input.city ?? "").split(",")[0];
  if (!isEmpty(state)) {
    const foreign = FOREIGN_INDEX.get(tight(state));
    if (foreign) return { kind: "foreign", country: foreign };
    if (!isAmbiguousMexico(state)) {
      const hit = lookup(STATE_INDEX, state, 2, 6);
      if (hit) return { kind: "state", state: hit };
      // The city was typed in the state box ("tulum").
      const asCity = lookup(CITY_INDEX, state, 1, 6);
      if (asCity) return { kind: "state", state: asCity.state };
    }
  }
  if (!isEmpty(cityPart)) {
    const city = lookup(CITY_INDEX, cityPart, 1, 6);
    if (city) return { kind: "state", state: city.state };
    if (!isAmbiguousMexico(cityPart)) {
      const asState = lookup(STATE_INDEX, cityPart, 0, 99);
      if (asState) return { kind: "state", state: asState };
    }
  }
  return isEmpty(state) && isEmpty(cityPart) ? { kind: "empty" } : { kind: "unidentified" };
}

/** Display name for a typed city, or null when it isn't a usable city. */
export function resolveCity(raw: string | null | undefined, place: ResolvedPlace): string | null {
  const first = String(raw ?? "").split(",")[0].trim();
  if (isEmpty(first)) return null;
  const st = place.kind === "state" ? place.state : null;
  const known = lookup(CITY_INDEX, first, 1, 6);
  if (known) return known.label;
  const asState = lookup(STATE_INDEX, first, 1, 6);
  if (asState?.code === "CMX") return asState.name;
  if (isAmbiguousMexico(first)) return st?.code === "CMX" ? "Ciudad de México" : null;
  // Villahermosa is the seat of the "Centro" municipality.
  if (tight(first) === "centro") return st?.code === "TAB" ? "Villahermosa" : null;
  // States whose capital has the same name are also cities; the rest are not.
  if (asState) return ["PUE", "OAX", "CAM", "QUE", "CHH", "DUR", "ZAC", "SLP", "AGU", "GUA", "VER", "TLA", "COL"].includes(asState.code) ? asState.name : null;
  return first
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/(^|[\s-])(\p{L})/gu, (_m, sep: string, ch: string) => sep + ch.toUpperCase())
    .replace(/ (De|Del|La|Las|Los|Y)(?= )/g, (w) => w.toLowerCase());
}
