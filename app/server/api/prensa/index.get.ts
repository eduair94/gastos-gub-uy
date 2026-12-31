import { defineEventHandler, getQuery } from 'h3'
import { connectToDatabase } from '../../utils/database'
import { PressItemModel } from '../../utils/models'
import { PRESS_NOTICE, PRESS_PROJECTION, pressRow, readPressFilter } from '../../utils/press'
import { toInt } from '../../utils/query'

/** Busca titulares en el archivo de prensa. Lee nuestra base: nunca le pide nada a un medio. */
const MAX_LIMIT = 60
const MAX_PAGE = 500
const MAX_TIME_MS = 5000

export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const filter = readPressFilter(query)
  const limit = toInt(query.limit, 30, 1, MAX_LIMIT)
  const page = toInt(query.page, 1, 1, MAX_PAGE)

  await connectToDatabase()
  const [rows, total] = await Promise.all([
    PressItemModel.find(filter, PRESS_PROJECTION).sort({ publishedAt: -1, _id: -1 })
      .skip((page - 1) * limit).limit(limit).maxTimeMS(MAX_TIME_MS).lean(),
    PressItemModel.countDocuments(filter).maxTimeMS(MAX_TIME_MS),
  ])

  return {
    success: true,
    data: {
      items: rows.map(pressRow),
      pagination: { page, limit, total, pages: Math.min(MAX_PAGE, Math.ceil(total / limit)) },
      notice: PRESS_NOTICE,
    },
  }
})
