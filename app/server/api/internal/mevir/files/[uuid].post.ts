import { createError, defineEventHandler, getRouterParam } from 'h3'
import { MevirFileModel, MevirReadingModel } from '../../../../../../shared/models/mevir_reading'
import { isMevirUuid, isReadableFile } from '../../../../../../shared/open-calls/mevir-feed'
import { connectToDatabase } from '../../../../utils/database'
import { mevirReaderBody } from '../../../../utils/mevir-reader'

/** Guarda un archivo de la última lista. El job le saca el texto: leer un PDF acá frena las páginas. */
export default defineEventHandler(async (event) => {
  const bytes = await mevirReaderBody(event)
  const uuid = getRouterParam(event, 'uuid')
  if (!isMevirUuid(uuid)) throw createError({ statusCode: 400, statusMessage: 'Archivo inválido' })

  await connectToDatabase()
  const reading = await MevirReadingModel.findOne({ key: 'latest' }).lean()
  const file = reading?.calls.flatMap(call => call.files).find(f => f.uuid === uuid)
  if (!file || !isReadableFile(file)) throw createError({ statusCode: 404, statusMessage: 'Ese archivo no está en la lista' })

  await MevirFileModel.updateOne(
    { uuid },
    { $set: { mime: file.mime, bytes, receivedAt: new Date() }, $unset: { text: 1 } },
    { upsert: true },
  )
  return { success: true }
})
