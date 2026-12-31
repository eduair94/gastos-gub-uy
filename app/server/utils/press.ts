import { createError } from 'h3'
import type { IPressItem } from '../../../shared/models/press_item'
import { outletById } from '../../../shared/press/outlets'
import { PressQueryError, pressFilter } from '../../../shared/press/query'

export const PRESS_NOTICE = 'Titulares de terceros. El sitio no verificó su contenido. El enlace va al medio que lo publicó.'

export const PRESS_PROJECTION = 'outletId sourceType title url section publishedAt firstSeenAt political'

/** El filtro de la consulta, o un 400 que dice qué parámetro está mal. */
export function readPressFilter(query: Record<string, unknown>): Record<string, unknown> {
  try {
    return pressFilter(query)
  } catch (error) {
    if (error instanceof PressQueryError) throw createError({ statusCode: 400, statusMessage: 'Bad Request', message: error.message })
    throw error
  }
}

type Row = Pick<IPressItem, 'outletId' | 'sourceType' | 'title' | 'url' | 'section' | 'publishedAt' | 'firstSeenAt' | 'political'>

export function pressRow(row: Row) {
  return {
    outlet: { id: row.outletId, name: outletById(row.outletId)?.name ?? row.outletId },
    sourceType: row.sourceType,
    title: row.title,
    url: row.url,
    section: row.section,
    publishedAt: row.publishedAt,
    firstSeenAt: row.firstSeenAt,
    political: row.political,
  }
}
