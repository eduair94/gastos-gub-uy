import { encodeQueryList } from "./utils/query-list";
import { containsWords, normalizeText, significantWords, tokenize } from "./utils/text";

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
  "6": { name: "Ministerio de Relaciones Exteriores", acronym: "MRREE", single: true },
  "7": { name: "Ministerio de Ganadería, Agricultura y Pesca", acronym: "MGAP" },
  "8": { name: "Ministerio de Industria, Energía y Minería", acronym: "MIEM" },
  "9": { name: "Ministerio de Turismo", acronym: "MINTUR" },
  "10": { name: "Ministerio de Transporte y Obras Públicas", acronym: "MTOP" },
  "11": { name: "Ministerio de Educación y Cultura", acronym: "MEC" },
  "12": { name: "Ministerio de Salud Pública", acronym: "MSP" },
  "13": { name: "Ministerio de Trabajo y Seguridad Social", acronym: "MTSS" },
  "14": { name: "Ministerio de Vivienda y Ordenamiento Territorial", acronym: "MVOT" },
  "15": { name: "Ministerio de Desarrollo Social", acronym: "MIDES" },
  "19": { name: "Tribunal de lo Contencioso Administrativo", acronym: "TCA", single: true },
  "25": { name: "Administración Nacional de Educación Pública", acronym: "ANEP" },
  "26": { name: "Universidad de la República", acronym: "UDELAR" },
  "27": { name: "Instituto del Niño y Adolescente del Uruguay", acronym: "INAU", single: true },
  "28": { name: "Banco de Previsión Social", acronym: "BPS", single: true },
  "29": { name: "Administración de Servicios de Salud del Estado", acronym: "ASSE" },
  "31": { name: "Universidad Tecnológica del Uruguay", acronym: "UTEC" },
  "34": { name: "Junta de Transparencia y Ética Pública", acronym: "JUTEP", single: true },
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
export function parentBody(id: Id, name?: string | null | undefined): OrganismBody | null {
  const body = bodyOf(id);
  return body && !body.single && normalizeText(name) !== normalizeText(body.name) ? body : null;
}

/** El nombre para mostrar. Una oficina central sin nombre propio lleva primero su ministerio. */
export function organismLabel(id: Id, name: string | null | undefined): string {
  const own = name?.replace(/\s+/g, " ").trim() ?? "";
  return id && UNNAMED_HEAD_OFFICES.includes(id) && own ? `${bodyOf(id)!.name} · ${own}` : own;
}

/**
 * El nombre para una lista donde se busca escribiendo: suma la sigla. Un nombre que está en dos
 * cuerpos va sin sigla: el Instituto Nacional de Alimentación pasó del MTSS al MIDES.
 */
export function organismOptionLabel(ids: readonly string[], name: string | null | undefined): string {
  const label = organismLabel(ids[0], name);
  const acronyms = new Set(ids.map(id => bodyOf(id)?.acronym));
  const acronym = acronyms.size === 1 ? [...acronyms][0] : undefined;
  return !acronym || normalizeText(label).includes(normalizeText(acronym)) ? label : `${label} (${acronym})`;
}

/** `<inciso>-<unidad>`, la forma de `buyer.id`. */
export function isOrganismId(value: string): boolean {
  return /^\d{1,3}-\d{1,4}$/.test(value);
}

/**
 * El filtro del explorador para un organismo. Va por id: por nombre, la ficha de Salud Pública abría
 * las compras de ocho ministerios. Sin id queda el nombre, que ya sale listo para la URL.
 */
export function organismFilter(id: Id, name: string): { buyerIds: string } | { buyers: string } {
  return id ? { buyerIds: id } : { buyers: encodeQueryList([name]) };
}

/** Si el organismo coincide con lo escrito, por su nombre, su ministerio o su sigla. */
export function organismMatches(id: Id, name: string, query: string): boolean {
  const inciso = id?.split("-")[0];
  return containsWords(name, query)
    || bodiesNamedBy(query).some(body => body.inciso === inciso && containsWords(name, body.rest));
}

/**
 * Las oficinas que la frase nombra por su nombre completo: las que se llaman así, y todas las del cuerpo
 * que se llama así. De un ministerio alcanza el comienzo: «ministerio de educación».
 *
 * Es más estricta que `bodiesNamedBy`, que elige entre organismos. Acá la frase también puede buscar un
 * texto: «servicios de salud» está en el nombre de ASSE y no nombra a ASSE. Una palabra sola nunca alcanza.
 */
export function organismsNamed(
  phrase: string, organisms: ReadonlyArray<{ id: string; name: string }>,
): { name: string; ids: string[] } | null {
  if (significantWords(phrase).length < 2) return null;
  const plain = (text: string) => tokenize(text).join(" ");
  const said = plain(phrase);
  const bodies = Object.entries(BODIES).filter(([, { name }]) => {
    const full = plain(name);
    return full === said || (said.startsWith("ministerio ") && full.startsWith(`${said} `));
  });
  const [inciso, body] = bodies.length === 1 ? bodies[0]! : [];
  const name = body?.name ?? phrase;
  const named = organisms.filter(({ id, name: own }) => id.split("-")[0] === inciso || plain(own) === plain(name));
  return named.length ? { name: body?.name ?? named[0]!.name.trim(), ids: named.map(({ id }) => id) } : null;
}

const BODY_WORDS = Object.entries(BODIES).map(([inciso, { name, acronym }]) =>
  ({ inciso, name: tokenize(name), acronym: tokenize(acronym) }));

/**
 * Los cuerpos que la búsqueda nombra, con lo que el nombre de la unidad todavía tiene que cumplir.
 *
 * La sigla nombra al cuerpo siempre: de «asse rocha» queda «rocha». Las palabras de su nombre lo
 * nombran cuando la búsqueda tiene dos o más: «salud» sola traería las 85 unidades de ASSE. Así
 * también se encuentra lo que el sitio muestra, «Ministerio de Salud Pública · Dirección General».
 *
 * Si un cuerpo cumple con todo lo escrito, los demás no cuentan: «ministerio del interior» no trae
 * a las unidades «del interior» de otro ministerio.
 */
export function bodiesNamedBy(query: string): Array<{ inciso: string; rest: string }> {
  const words = significantWords(query);
  const named = BODY_WORDS.flatMap(({ inciso, name, acronym }) => {
    const byAcronym = acronym.length > 0 && acronym.every(word => words.includes(word));
    const rest = words.filter(word => !name.includes(word) && !(byAcronym && acronym.includes(word)));
    const named = byAcronym || (words.length > 1 && rest.length < words.length);
    return named ? [{ inciso, rest: rest.join(" ") }] : [];
  });
  const whole = named.filter(body => !body.rest);
  return whole.length ? whole : named;
}
