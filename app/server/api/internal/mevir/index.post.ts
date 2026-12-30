import { createError, defineEventHandler } from 'h3'
import { MevirFileModel, MevirReadingModel } from '../../../../../shared/models/mevir_reading'
import { readMevirFeed, wantedFiles } from '../../../../../shared/open-calls/mevir-feed'
import { sourceClock } from '../../../../../shared/utils/deadline'
import { connectToDatabase } from '../../../utils/database'
import { mevirReaderBody } from '../../../utils/mevir-reader'

/** Recibe la lista de MEVIR y contesta qué archivos faltan. El job de llamados la pasa a `open_calls`. */
export default defineEventHandler(async (event) => {
  const body = await mevirReaderBody(event)
  let payload: unknown = null
  try {
    payload = JSON.parse(body.toString('utf8'))
  }
  catch { /* readMevirFeed devuelve vacío y contesta el 422 de abajo */ }
  const calls = readMevirFeed(payload)
  if (!calls.length) throw createError({ statusCode: 422, statusMessage: 'No es la lista de MEVIR' })

  await connectToDatabase()
  const fetchedAt = new Date()
  await MevirReadingModel.updateOne({ key: 'latest' }, { $set: { calls, fetchedAt } }, { upsert: true })
  const have = await MevirFileModel.distinct('uuid')
  const wanted = wantedFiles(calls, new Set(have), sourceClock(fetchedAt).toISOString().slice(0, 19))
  return { success: true, data: { calls: calls.length, wanted } }
})
