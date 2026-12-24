import { createError } from 'h3'
import { Types, type Model } from 'mongoose'
import { type Cursor, encodeCursor, parseSince } from './cursor'
import { toInt } from './query'
import { isTimeLimitError } from './search-contracts'

/**
 * Los feeds `/api/v1/{tenders,anomalies,awards}/changes`: lo que el sitio registró después de un cursor.
 *
 * Cada página va de la más nueva a la más vieja. `nextCursor` es la fila más nueva de la página, y
 * con `since` se leen las filas siguientes. Hasta el 24-12-2026 `since` daba las filas ANTERIORES al
 * cursor: quien sondeaba novedades retrocedía en el tiempo y no veía ninguna.
 */

/**
 * Las filas recientes esperan. Un job sella todas sus filas con la hora en que arranca y las escribe
 * después: sin esta espera, un sondeo a mitad del job deja atrás las que faltan. La sincronización
 * de llamados tarda 10 s y la detección de anomalías 40 s (20-12-2026).
 */
const SETTLE_MS = 5 * 60 * 1000

const MAX_TIME_MS = 8000

/** El campo que dice cuándo entró la fila. `_id` guarda ese instante en sus primeros cuatro bytes. */
type Clock = '_id' | 'firstSeenAt' | 'firstDetectedAt'
type Row = Record<string, unknown> & { _id: unknown }

const idAt = (t: number) => Types.ObjectId.createFromTime(Math.floor(t / 1000))

/** Qué filas entran: después de `since` y hasta `until`. */
export function changesRange(clock: Clock, since: Cursor | null, until: number): Record<string, unknown> {
  if (clock === '_id') {
    if (!since) return { _id: { $lt: idAt(until) } }
    const after = /^0+$/.test(since.id) ? idAt(since.t) : new Types.ObjectId(since.id)
    return { _id: { $gt: after, $lt: idAt(until) } }
  }
  const settled = { [clock]: { $lte: new Date(until) } }
  if (!since) return settled
  const at = new Date(since.t)
  // El `$gte` acota el índice; el `$or` desempata las filas del mismo instante.
  return {
    $and: [
      { [clock]: { $gte: at, $lte: new Date(until) } },
      { $or: [{ [clock]: { $gt: at } }, { [clock]: at, _id: { $gt: new Types.ObjectId(since.id) } }] },
    ],
  }
}

function cursorOf(clock: Clock, row: Row): Cursor {
  const id = String(row._id)
  const at = clock === '_id' ? new Types.ObjectId(id).getTimestamp() : new Date(row[clock] as Date)
  return { t: at.getTime(), id }
}

/** Arma la página. `rows` llega en orden ascendente cuando hay `since`, y descendente cuando no. */
export function changesPage<T extends Row>(
  { clock, rows, since, until, limit }: { clock: Clock, rows: T[], since: Cursor | null, until: number, limit: number },
) {
  const data = since ? [...rows].reverse() : rows
  // Sin filas nuevas el cursor no avanza. Sin cursor ni filas, el punto de partida es ahora.
  const next = data[0] ? cursorOf(clock, data[0]) : since ?? { t: until, id: '0'.repeat(24) }
  return {
    success: true as const,
    data,
    nextCursor: encodeCursor(next),
    /** Quedan filas más nuevas que `nextCursor`: pedí la página que sigue sin esperar. */
    hasMore: since !== null && rows.length === limit,
  }
}

export async function readChanges<T extends Row>(
  model: Model<any>,
  { query, clock, filter, projection }: { query: Record<string, unknown>, clock: Clock, filter: Record<string, unknown>, projection: string },
) {
  const limit = toInt(query.limit, 25, 1, 50)
  const since = parseSince(query.since)
  const until = Date.now() - SETTLE_MS
  const direction = since ? 1 : -1
  try {
    const rows = await model.find({ $and: [filter, changesRange(clock, since, until)] })
      .select(projection)
      .sort(clock === '_id' ? { _id: direction } : { [clock]: direction, _id: direction })
      .limit(limit)
      .maxTimeMS(MAX_TIME_MS)
      .lean<T[]>()
    return changesPage({ clock, rows, since, until, limit })
  }
  catch (error) {
    if (!isTimeLimitError(error)) throw error
    throw createError({ statusCode: 503, statusMessage: 'Feed timed out: use a more recent since or fewer filters', cause: error })
  }
}
