import { containsWords, normalizeText, tokenize } from "./utils/text";

/**
 * A qué cuerpo del Estado pertenece un organismo comprador, y su sigla.
 *
 * El feed nombra a la unidad y no al ministerio. El 24-12-2026 ocho organismos distintos se llamaban
 * «Dirección General de Secretaría»: 67.373 compras de Salud, Educación, Ganadería y otros cinco
 * ministerios con el mismo nombre. Buscar «ANTEL» o «MSP» no encontraba ningún organismo.
 *
 * `buyer.id` es `<inciso>-<unidad>`. El inciso da el cuerpo. Los 80 a 98 no están: `-1` es la
 * Intendencia y `-2` la Junta, y el nombre ya lo dice.
 */
export interface OrganismBody {
  name: string;
  acronym?: string;
  /** Todo el inciso es un solo organismo: su nombre ya es el del cuerpo. */
  single?: true;
}

const BODIES: Readonly<Record<string, OrganismBody>> = {
  "1": { name: "Poder Legislativo" },
  "2": { name: "Presidencia de la República" },
  "3": { name: "Ministerio de Defensa Nacional", acronym: "MDN" },
  "4": { name: "Ministerio del Interior" },
  "5": { name: "Ministerio de Economía y Finanzas", acronym: "MEF" },
  "7": { name: "Ministerio de Ganadería, Agricultura y Pesca", acronym: "MGAP" },
  "8": { name: "Ministerio de Industria, Energía y Minería", acronym: "MIEM" },
  "9": { name: "Ministerio de Turismo", acronym: "MINTUR" },
  "10": { name: "Ministerio de Transporte y Obras Públicas", acronym: "MTOP" },
  "11": { name: "Ministerio de Educación y Cultura", acronym: "MEC" },
  "12": { name: "Ministerio de Salud Pública", acronym: "MSP" },
  "13": { name: "Ministerio de Trabajo y Seguridad Social", acronym: "MTSS" },
  "14": { name: "Ministerio de Vivienda y Ordenamiento Territorial", acronym: "MVOT" },
  "15": { name: "Ministerio de Desarrollo Social", acronym: "MIDES" },
  "25": { name: "Administración Nacional de Educación Pública", acronym: "ANEP" },
  "26": { name: "Universidad de la República", acronym: "UDELAR" },
  "28": { name: "Banco de Previsión Social", acronym: "BPS", single: true },
  "29": { name: "Administración de Servicios de Salud del Estado", acronym: "ASSE" },
  "31": { name: "Universidad Tecnológica del Uruguay", acronym: "UTEC" },
  "35": { name: "Instituto Nacional de Inclusión Social Adolescente", acronym: "INISA", single: true },
  "36": { name: "Ministerio de Ambiente" },
  "50": { name: "Banco Central del Uruguay", acronym: "BCU", single: true },
  "51": { name: "Banco de la República Oriental del Uruguay", acronym: "BROU", single: true },
  "52": { name: "Banco Hipotecario del Uruguay", acronym: "BHU", single: true },
  "53": { name: "Banco de Seguros del Estado", acronym: "BSE", single: true },
  "60": { name: "Administración Nacional de Combustibles, Alcohol y Portland", acronym: "ANCAP", single: true },
  "61": { name: "Administración Nacional de Usinas y Trasmisiones Eléctricas", acronym: "UTE", single: true },
  "62": { name: "Administración de los Ferrocarriles del Estado", acronym: "AFE", single: true },
  "64": { name: "Administración Nacional de Puertos", acronym: "ANP", single: true },
  "65": { name: "Administración Nacional de Telecomunicaciones", acronym: "ANTEL", single: true },
  "66": { name: "Administración de las Obras Sanitarias del Estado", acronym: "OSE", single: true },
  "67": { name: "Administración Nacional de Correos", acronym: "Correo Uruguayo", single: true },
  "68": { name: "Agencia Nacional de Vivienda", acronym: "ANV", single: true },
  "69": { name: "Unidad Reguladora de Servicios de Energía y Agua", acronym: "URSEA", single: true },
  "70": { name: "Instituto Nacional de Colonización", acronym: "INC", single: true },
  "71": { name: "Unidad Reguladora de Servicios de Comunicaciones", acronym: "URSEC", single: true },
};

/** Las oficinas centrales con un nombre que no dice de qué cuerpo son. */
export const UNNAMED_HEAD_OFFICES: readonly string[] = [
  "3-1", "7-1", "8-1", "9-1", "10-1", "11-1", "12-1", "13-1", "14-1", "15-1", "25-1", "26-1", "36-1",
];

type Id = string | null | undefined;

function bodyOf(id: Id): OrganismBody | null {
  return id ? BODIES[id.split("-")[0]!] ?? null : null;
}

/** El ministerio o ente del que depende la unidad. Null cuando el nombre propio ya es el del cuerpo. */
export function parentBody(id: Id): OrganismBody | null {
  const body = bodyOf(id);
  return body && !body.single ? body : null;
}

/** El nombre para mostrar. Una oficina central sin nombre propio lleva primero su ministerio. */
export function organismLabel(id: Id, name: string | null | undefined): string {
  const own = name?.replace(/\s+/g, " ").trim() ?? "";
  return id && UNNAMED_HEAD_OFFICES.includes(id) && own ? `${bodyOf(id)!.name} · ${own}` : own;
}

/** El nombre para una lista donde se busca escribiendo: suma la sigla. */
export function organismOptionLabel(id: Id, name: string | null | undefined): string {
  const label = organismLabel(id, name);
  const acronym = bodyOf(id)?.acronym;
  return !acronym || normalizeText(label).includes(normalizeText(acronym)) ? label : `${label} (${acronym})`;
}

/** Si el organismo coincide con lo escrito, por su nombre, su ministerio o su sigla. */
export function organismMatches(id: Id, name: string, query: string): boolean {
  const body = bodyOf(id);
  return containsWords(name, query) || (body !== null && restOfQuery(body, query) !== null
    && containsWords(name, restOfQuery(body, query)!));
}

/**
 * Lo que queda de la búsqueda después de nombrar al cuerpo. Null si no lo nombra.
 *
 * La sigla lo nombra siempre: de «asse rocha» queda «rocha». El nombre lo nombra con dos palabras o
 * más: «salud» sola traería las 85 unidades de ASSE.
 */
function restOfQuery(body: OrganismBody, query: string): string | null {
  const words = tokenize(query);
  const acronym = tokenize(body.acronym);
  if (acronym.length && acronym.every(word => words.includes(word))) {
    return words.filter(word => !acronym.includes(word)).join(" ");
  }
  const own = tokenize(body.name);
  return words.length > 1 && words.every(word => own.includes(word)) ? "" : null;
}

/** Los cuerpos que la búsqueda nombra, con lo que el nombre de la unidad todavía tiene que cumplir. */
export function bodiesNamedBy(query: string): Array<{ inciso: string; rest: string }> {
  return Object.entries(BODIES).flatMap(([inciso, body]) => {
    const rest = restOfQuery(body, query);
    return rest === null ? [] : [{ inciso, rest }];
  });
}
