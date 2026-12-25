/**
 * Text normalization shared by the open-call projector (building `searchText`)
 * and the watch keyword store + matcher. Both sides MUST normalize identically,
 * or a keyword the user typed with accents/case would never match the call text.
 *
 * Normalization: lowercase, strip diacritics (NFD + combining-mark removal),
 * collapse whitespace, trim.
 */
const COMBINING_MARKS = /[̀-ͯ]/g;

export function normalizeText(input: string | null | undefined): string {
  if (!input) return "";
  return input
    .toLowerCase()
    .normalize("NFD")
    .replace(COMBINING_MARKS, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** A single keyword/phrase normalized for storage and comparison. */
export function normalizeKeyword(input: string | null | undefined): string {
  return normalizeText(input);
}

/** Word tokens of a normalized string (alphanumeric runs). */
export function tokenize(input: string | null | undefined): string[] {
  return normalizeText(input)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/**
 * True when `phrase` occurs in `haystack` after normalization. A multi-word
 * phrase matches as a normalized substring; a single token matches on word
 * boundaries so "tv" does not hit "atv".
 */
export function phraseMatches(haystack: string, phrase: string): boolean {
  const h = normalizeText(haystack);
  const p = normalizeKeyword(phrase);
  if (!p) return false;
  if (p.includes(" ")) return h.includes(p);
  // Single token: word-boundary match against the normalized haystack.
  return new RegExp(`(^|[^a-z0-9])${escapeRegExp(p)}([^a-z0-9]|$)`).test(h);
}

/**
 * Las palabras clave que alguien escribió, normalizadas y sin repetir. Quien pega una lista escribe
 * «gasoil, diesel, fuel oil» en un solo campo: guardada como una frase, la alerta no avisa nunca.
 * La coma entre dos cifras es un decimal y no separa.
 */
export function splitKeywords(values: readonly string[]): string[] {
  const parts = values.flatMap(value => value.split(/[;\n]|(?<!\d),|,(?!\d)/));
  return [...new Set(parts.map(normalizeKeyword).filter(Boolean))];
}

/** Singular y plural de una palabra ya normalizada. «guante» también busca «guantes», y al revés. */
function numberForms(word: string): string[] {
  if (word.length < 4 || /\d/.test(word)) return [word];
  const forms = [word, `${word}s`, `${word}es`];
  if (word.length > 4 && word.endsWith("s")) forms.push(word.slice(0, -1));
  if (word.length > 5 && word.endsWith("es")) forms.push(word.slice(0, -2));
  return forms;
}

/**
 * Un comparador de palabras clave que se arma una vez y se usa contra miles de textos.
 * `text` tiene que venir normalizado (`normalizeText`).
 */
export function keywordMatcher(keyword: string): (text: string) => boolean {
  const phrase = normalizeKeyword(keyword);
  if (!phrase) return () => false;
  const words = phrase.split(" ").map(word => `(?:${numberForms(word).map(escapeRegExp).join("|")})`);
  const pattern = new RegExp(`(?:^|[^a-z0-9])${words.join(" ")}(?:[^a-z0-9]|$)`);
  const isPhrase = words.length > 1;
  return text => (isPhrase && text.includes(phrase)) || pattern.test(text);
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const CONNECTORS = new Set("a al con de del e el en la las lo los o para por u un una y".split(" "));

/**
 * Las palabras de una búsqueda que dicen algo, sin repetir. «de» y «la» están en casi todo el corpus:
 * exigirlas dejaba afuera «Intendencia Rocha». Si la búsqueda es sólo conectores, valen ellos.
 */
export function significantWords(phrase: string): string[] {
  const words = [...new Set(tokenize(phrase))];
  const kept = words.filter(word => !CONNECTORS.has(word));
  return kept.length ? kept : words;
}

/**
 * Si el texto tiene todas las palabras de la búsqueda, en cualquier orden y sin mirar tildes. Una
 * búsqueda vacía coincide con todo. Es la regla de `wordsPattern` del servidor, para el navegador.
 */
export function containsWords(text: string, query: string): boolean {
  const haystack = normalizeText(text);
  return normalizeText(query).split(" ").every(word => haystack.includes(word));
}
