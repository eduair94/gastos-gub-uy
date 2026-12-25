import { createError } from 'h3'
import { splitKeywords } from '../../../shared/utils/text'

// Free-tier cap on watches per user — bounds the matcher's per-call work.
export const WATCH_CAP = Number(process.env.WATCH_CAP_FREE ?? 10)

const MAX_KEYWORDS = 60
// Categories are now SICE tokens (rubro nodes or article codes). One rubro node
// stands in for many articles, but a supplier declaring a broad offer can still
// pick many nodes, so the cap is generous. Adjustable without a redeploy.
const MAX_CATEGORIES = Number(process.env.WATCH_CATEGORY_CAP ?? 300)
const MAX_BUYERS = 50
const MAX_METHODS = 20

export interface WatchPayload {
  name: string
  active: boolean
  categories: string[]
  keywords: string[]
  keywordMode: 'any' | 'all'
  buyers: string[]
  minValue?: number
  maxValue?: number
  procurementMethods?: string[]
}

function toStrArray(v: unknown): string[] {
  if (v === undefined || v === null || v === '') return []
  const arr = Array.isArray(v) ? v : [v]
  return arr.map(x => String(x).trim()).filter(Boolean)
}

function numOrUndef(v: unknown): number | undefined {
  if (v === undefined || v === null || v === '') return undefined
  const n = Number(v)
  return Number.isFinite(n) ? n : undefined
}

/** Validates + normalizes a watch payload from a request body. */
export function parseWatchPayload(body: Record<string, unknown> | null): WatchPayload {
  const name = String(body?.name ?? '').trim().slice(0, 120)
  if (!name) {
    throw createError({ statusCode: 400, statusMessage: 'El nombre de la alerta es obligatorio' })
  }

  const categories = Array.from(new Set(toStrArray(body?.categories))).slice(0, MAX_CATEGORIES)
  // Keywords are normalized on the way in so they compare identically to a call's
  // searchText (shared/utils/text) — the whole matcher depends on this parity.
  const keywords = splitKeywords(toStrArray(body?.keywords))
  // Cortar la lista en silencio dejaba a la persona esperando avisos de palabras que no se guardaron.
  if (keywords.length > MAX_KEYWORDS) {
    throw createError({ statusCode: 400, statusMessage: `Una alerta admite hasta ${MAX_KEYWORDS} palabras clave y esta tiene ${keywords.length}. Dividila en dos.` })
  }
  const buyers = Array.from(new Set(toStrArray(body?.buyers))).slice(0, MAX_BUYERS)
  const procurementMethods = Array.from(new Set(toStrArray(body?.procurementMethods))).slice(0, MAX_METHODS)

  if (!categories.length && !keywords.length && !buyers.length) {
    throw createError({ statusCode: 400, statusMessage: 'Definí al menos una categoría, palabra clave u organismo' })
  }

  const keywordMode: 'any' | 'all' = body?.keywordMode === 'all' ? 'all' : 'any'
  const active = body?.active === undefined ? true : Boolean(body.active)
  const minValue = numOrUndef(body?.minValue)
  const maxValue = numOrUndef(body?.maxValue)
  // Una alerta así se guarda bien y no avisa nunca.
  if (minValue !== undefined && maxValue !== undefined && minValue > maxValue) {
    throw createError({ statusCode: 400, statusMessage: 'El monto mínimo es mayor que el máximo' })
  }

  const payload: WatchPayload = { name, active, categories, keywords, keywordMode, buyers }
  if (minValue !== undefined) payload.minValue = minValue
  if (maxValue !== undefined) payload.maxValue = maxValue
  if (procurementMethods.length) payload.procurementMethods = procurementMethods
  return payload
}
