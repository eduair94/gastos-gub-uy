import type { IWebhookFilters, WebhookEvent } from '../types/monitor'

type FilterName = keyof IWebhookFilters

/** Qué filtros entiende cada evento. Un filtro que el evento ignora deja pasar todo. */
export const WEBHOOK_FILTERS: Record<WebhookEvent, readonly FilterName[]> = {
  'tender.matched': ['categories', 'keywords', 'buyers', 'minAmount'],
  'anomaly.detected': ['minZ', 'severity', 'minAmount'],
  'award.created': ['supplierId', 'buyers', 'minAmount'],
}

export const WEBHOOK_EVENTS = Object.keys(WEBHOOK_FILTERS) as WebhookEvent[]

const SEVERITIES = ['low', 'medium', 'high', 'critical']
const MAX_VALUES = 100

const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''
const isList = (v: unknown): v is string[] => Array.isArray(v) && v.length <= MAX_VALUES && v.every(isText)
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0

const RULES: Record<FilterName, { valid: (v: unknown) => boolean, expected: string }> = {
  categories: { valid: isList, expected: `una lista de hasta ${MAX_VALUES} textos` },
  keywords: { valid: isList, expected: `una lista de hasta ${MAX_VALUES} textos` },
  buyers: { valid: isList, expected: `una lista de hasta ${MAX_VALUES} textos` },
  minAmount: { valid: isNumber, expected: 'un número' },
  minZ: { valid: isNumber, expected: 'un número' },
  severity: { valid: v => SEVERITIES.includes(v as string), expected: SEVERITIES.join(', ') },
  supplierId: { valid: isText, expected: 'un texto' },
}

/** Los filtros que entienden TODOS los eventos elegidos. */
export function filtersForEvents(events: readonly WebhookEvent[]): FilterName[] {
  return (Object.keys(RULES) as FilterName[]).filter(name => events.length > 0 && events.every(e => WEBHOOK_FILTERS[e].includes(name)))
}

/**
 * Lee los filtros de una suscripción. Un filtro mal escrito es un error y no se descarta:
 * sin él, el integrador recibiría todos los eventos y creería que está filtrando.
 */
export function parseWebhookFilters(raw: unknown, events: readonly WebhookEvent[]): IWebhookFilters | undefined {
  if (raw === undefined || raw === null) return undefined
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('filters tiene que ser un objeto')

  const allowed = filtersForEvents(events)
  const out: Record<string, unknown> = {}
  for (const [name, value] of Object.entries(raw)) {
    if (value === undefined || value === null || (Array.isArray(value) && value.length === 0)) continue
    const rule = Object.hasOwn(RULES, name) ? RULES[name as FilterName] : undefined
    if (!rule) throw new Error(`Filtro desconocido: ${name}`)
    if (!allowed.includes(name as FilterName)) {
      const event = events.find(e => !WEBHOOK_FILTERS[e].includes(name as FilterName))
      throw new Error(`El filtro ${name} no se aplica a ${event}. Creá un webhook por evento.`)
    }
    if (!rule.valid(value)) throw new Error(`El filtro ${name} tiene que ser ${rule.expected}`)
    out[name] = value
  }
  return Object.keys(out).length ? out as IWebhookFilters : undefined
}
