import { createError } from 'h3'

/**
 * El cursor de los feeds «novedades desde»: un instante en ms y el `_id` que desempata.
 */
export interface Cursor { t: number, id: string }

/** Menor que cualquier `_id`: desde el instante, inclusive. */
export const FIRST_ID = '0'.repeat(24)

/** El último instante que entra en un `_id`: 7-2-2106. Una fecha posterior volvería a 1970. */
const MAX_ID_TIME = 2 ** 32 * 1000

export function encodeCursor(c: Cursor): string {
  return Buffer.from(`${c.t}:${c.id}`, 'utf8').toString('base64url')
}

export function decodeCursor(s: string): Cursor | null {
  // `Buffer.from` no falla con un texto cualquiera: lo que lo delata es el contenido.
  const decoded = Buffer.from(s, 'base64url').toString('utf8')
  const match = /^(\d{1,15}):([0-9a-f]{24})$/i.exec(decoded)
  return match ? { t: Number(match[1]), id: match[2]! } : null
}

/**
 * Lee `since`: un `nextCursor` anterior, o una fecha ISO. Sin huso, la fecha es UTC.
 *
 * Un valor ilegible responde 400. Antes se ignoraba y la respuesta era la primera página: quien
 * escribía `?since=2026-07-01`, como decía el README, recibía otra cosa sin enterarse.
 */
export function parseSince(raw: unknown): Cursor | null {
  if (raw === undefined || raw === null || raw === '') return null
  if (typeof raw === 'string') {
    const cursor = decodeCursor(raw)
    if (cursor) return cursor
    const [, date, time = 'T00:00', zone = 'Z'] = /^(\d{4}-\d{2}-\d{2})(T[\d:.]+)?(Z|[+-]\d{2}:\d{2})?$/.exec(raw) ?? []
    const t = date ? Date.parse(date + time + zone) : Number.NaN
    if (t >= 0 && t < MAX_ID_TIME) return { t, id: FIRST_ID }
  }
  throw createError({
    statusCode: 400,
    statusMessage: 'Invalid since: use a previous nextCursor or an ISO date such as 2026-07-01',
  })
}
