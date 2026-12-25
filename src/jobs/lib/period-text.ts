/** Un período guardado como «2006–2026» o «2022», dentro de una frase: «entre 2006 y 2026», «en 2022». */
export function inYearsEs(period: string): string {
  const [from, to] = period.split("–");
  return to ? `entre ${from} y ${to}` : `en ${from}`;
}

export function inYearsEn(period: string): string {
  const [from, to] = period.split("–");
  return to ? `between ${from} and ${to}` : `in ${from}`;
}
