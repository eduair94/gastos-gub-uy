/**
 * Si un año se puede comparar con el anterior.
 *
 * Un año cerrado puede estar incompleto. En 2026 Montevideo, Canelones, la ANP, ANCAP y el BROU
 * dejaron de publicar en el feed. El 1 de enero de 2027 el sitio habría tomado 2026 como el último
 * año completo, con una caída del gasto que no existió.
 */

/** Las compras que publicó un organismo en cada año. */
export interface BodyYears {
  name: string;
  /** `[año, cantidad de compras]`. */
  byYear: ReadonlyArray<readonly [number, number]>;
}

/** Antes de 2010 cada año sumaba y perdía decenas de organismos: la regla no distingue nada. */
const FIRST_STABLE_YEAR = 2010;
/** Un organismo con menos compras que esto entra y sale sin que el total lo note. */
const MIN_PURCHASES = 20;
/** Un organismo «falta» cuando publica menos de esta parte de lo que publicó el último año completo. */
const MISSING_BELOW = 0.2;
/**
 * La parte de las compras del último año completo que hicieron los organismos que faltan.
 * Medido el 24-12-2026: 21,8 % en 2026, 10,6 % en 2025 y menos de 3 % entre 2010 y 2024.
 */
const INCOMPLETE_FROM = 0.15;

/**
 * Los organismos que faltan en `year`, del más grande al más chico. Lista vacía: el año está completo.
 * Se mide contra el último año completo: contra un año incompleto, el que sigue ausente no falta.
 */
export function bodiesMissingIn(year: number, bodies: readonly BodyYears[]): string[] {
  let baseline = Math.min(year, FIRST_STABLE_YEAR) - 1;
  for (let y = FIRST_STABLE_YEAR; y < year; y++) {
    if (!missingSince(baseline, y, bodies).length) baseline = y;
  }
  return missingSince(baseline, year, bodies);
}

function missingSince(baseline: number, year: number, bodies: readonly BodyYears[]): string[] {
  if (year < FIRST_STABLE_YEAR) return [];
  let total = 0;
  const missing: Array<{ name: string; before: number }> = [];
  for (const { name, byYear } of bodies) {
    const purchases = new Map(byYear);
    const before = purchases.get(baseline) ?? 0;
    total += before;
    if (before >= MIN_PURCHASES && (purchases.get(year) ?? 0) < before * MISSING_BELOW) missing.push({ name, before });
  }
  const lost = missing.reduce((sum, body) => sum + body.before, 0);
  if (!total || lost / total < INCOMPLETE_FROM) return [];
  return missing.sort((a, b) => b.before - a.before).map(body => body.name);
}
