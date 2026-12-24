/**
 * Qué compra un llamado, en una frase.
 *
 * El feed titula «Compra Directa 21586/2026» y deja el objeto en `description`. El 24-12-2026
 * eran 10.558 de los 10.559 llamados guardados. La lista, la ficha, los avisos y el título que
 * muestra Google repetían un número de expediente que no dice nada.
 */
export interface CallNaming {
  title?: string | null | undefined;
  description?: string | null | undefined;
}

/** Un tipo de procedimiento y un número, sin nada más: «Licitación Abreviada 28/2026». */
const REFERENCE_ONLY = /^[^\d]+\d[\d.]*(?:\/\d{4})?$/;

/** Largo que entra en dos líneas de una tarjeta. */
export const CALL_SUBJECT_MAX = 140;

function cleanDescription(raw: string): string {
  return raw
    // El sistema de origen guarda la raya «–» como «¿». Entre espacios nunca es una pregunta.
    .replace(/ ¿ /g, " – ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^["'“”«]+|["'“”»]+$/g, "")
    .replace(/[\s.,;:·–-]+$/, "");
}

function clipAtWord(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${cut.slice(0, space > max / 2 ? space : max - 1).replace(/[\s.,;:·–(-]+$/, "")}…`;
}

export function callSubject(call: CallNaming, max: number = CALL_SUBJECT_MAX): string {
  const title = (call.title ?? "").trim();
  if (title && !REFERENCE_ONLY.test(title)) return clipAtWord(title, max);
  const description = cleanDescription(call.description ?? "");
  return description ? clipAtWord(description, max) : title;
}

/** El número de expediente, cuando el objeto ya ocupa el lugar del título. */
export function callReference(call: CallNaming): string | null {
  const title = (call.title ?? "").trim();
  return title && title !== callSubject(call) ? title : null;
}
