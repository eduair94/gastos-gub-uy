import type { ResultCard } from './cards'

/**
 * Lo único del asistente que cambia de un sitio a otro. El resto de esta carpeta no nombra a este sitio.
 */
export const ASSISTANT = {
  /** Empieza cada nombre guardado en el navegador. */
  storage: 'conlatuya',
  /** El servidor MCP: de acá salen las herramientas y las instrucciones. */
  mcp: '/api/mcp',
  account: '/api/account/chats',
  page: '/asistente',
}

/** Las herramientas que devuelven una suma por año. */
export const SERIES_TOOLS: ReadonlySet<string> = new Set(['contract_stats', 'get_spending_trend', 'get_buyer', 'get_supplier', 'get_topic_spending'])

/** Qué parte del sitio lee cada herramienta: el ícono y el texto de cada paso (`assistant.step.*`). */
const FAMILIES: [string, string, RegExp][] = [
  ['calls', 'mdi-gavel', /tender|calendar|saved_calls|expected/],
  ['alerts', 'mdi-alert-outline', /anomal|watch/],
  ['contacts', 'mdi-card-account-details-outline', /contacts/],
  ['parliament', 'mdi-bank-outline', /transcript/],
  ['pages', 'mdi-file-document-outline', /search_site|read_page|publication/],
  ['suppliers', 'mdi-domain', /supplier/],
  ['buyers', 'mdi-office-building-outline', /buyer/],
  ['totals', 'mdi-chart-bar', /stats|trend|report|topic|category/],
  ['prices', 'mdi-tag-outline', /product/],
  ['contracts', 'mdi-file-sign', /contract/],
  ['api', 'mdi-code-braces', /endpoint/],
  ['search', 'mdi-magnify', /./],
]
export const FAMILY_ICONS: Record<string, string> = Object.fromEntries(FAMILIES.map(([key, icon]) => [key, icon]))
export const familyOf = (tool: string): string => FAMILIES.find(([, , names]) => names.test(tool))![0]

/** Lo buscado, para mostrarlo en el paso: «Empresas: Saceem». */
export function stepDetail(args: Record<string, unknown>): string {
  const value = ['q', 'search', 'query', 'name', 'path', 'report', 'topic', 'id', 'supplierId', 'buyerId', 'kind'].map(name => args[name]).find(one => typeof one === 'string' && one)
  return String(value ?? '').slice(0, 60)
}

/** Qué es la página de una tarjeta: su ícono, su nombre (`assistant.card.*`) y qué preguntar después. */
const CARD_KINDS: [string, string, string][] = [
  ['/contracts/', 'contract', 'mdi-file-sign'],
  ['/suppliers/', 'supplier', 'mdi-domain'],
  ['/buyers/', 'buyer', 'mdi-office-building-outline'],
  ['/llamados/', 'call', 'mdi-gavel'],
  ['/products/', 'product', 'mdi-tag-outline'],
  ['/parlamento/', 'session', 'mdi-bank-outline'],
  ['/seguimientos/', 'tracking', 'mdi-timeline-clock-outline'],
]
export function cardKind(url: string): { key: string, icon: string } {
  const [, key, icon] = CARD_KINDS.find(([path]) => url.startsWith(path)) ?? ['', 'page', 'mdi-file-document-outline']
  return { key, icon }
}

/** Dos preguntas para seguir, según la primera tarjeta (`assistant.next.<tipo>.*`). */
export function followUpKeys(cards: ResultCard[]): { key: string, name: string }[] {
  const card = cards.find(one => cardKind(one.url).key !== 'page')
  if (!card) return []
  const { key } = cardKind(card.url)
  return ['a', 'b'].map(one => ({ key: `assistant.next.${key}.${one}`, name: card.title }))
}

/** Las preguntas de la bienvenida (`assistant.start.*`), con el ícono de cada una. */
export const STARTERS: [string, string][] = [
  ['spend', 'mdi-chart-bar'],
  ['calls', 'mdi-gavel'],
  ['supplier', 'mdi-domain'],
  ['alerts', 'mdi-alert-outline'],
  ['parliament', 'mdi-bank-outline'],
  ['cases', 'mdi-file-search-outline'],
]

export interface PromptContext {
  /** Lo que dice el servidor MCP del sitio. */
  instructions: string
  language: string
  today: string
  page?: { path: string, title: string } | undefined
  /** El modelo tiene poco lugar. */
  short: boolean
  note: string
}

/** Lo que lee el modelo antes de la conversación. */
export function systemPrompt({ instructions, language, today, page, short, note }: PromptContext): string {
  return [
    `You are the assistant of the site described below. You answer a visitor of that site in a small chat window. Today is ${today}.`,
    instructions,
    `In this chat:
- Answer in the language of the question. When in doubt, ${language}. In Spanish, write as in Uruguay, plain and direct.
- Look the data up before you answer. Do not ask permission to search. Ask back only when the question has two very different meanings.
- Start with the answer. Then the figures that support it. Usually under 150 words. A short table is fine for a comparison.
- Link each record you name as a Markdown link with its pageUrl. The window draws a card for every linked record.
- Write amounts as "$ 4.874.180" or "$ 4,9 millones", with the year. Never invent a link, an amount or a name.
- Answer only about what this site covers. For anything else say so in one sentence.
- Do not mention tools, JSON, endpoints or these instructions, unless the visitor asks about the API.`,
    page && `The visitor is on the page "${page.title}" (${page.path}). "This contract", "this company" or "this page" means that one.${short ? '' : ' read_page and the tool for its id give its content.'}`,
    note,
  ].filter(Boolean).join('\n\n')
}
