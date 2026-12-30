import { createError, defineEventHandler, getHeader, getRouterParam } from 'h3'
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

  // MEVIR lista el archivo y contesta que no existe: queda sin texto, para no pedirlo cada hora.
  const missing = getHeader(event, 'x-file-missing') === '1'
  // Una página de error con código 200 no es el archivo.
  if (!missing && bytes.length !== file.bytes) throw createError({ statusCode: 422, statusMessage: 'El archivo no tiene el tamaño de la lista' })

  const received = { mime: file.mime, receivedAt: new Date() }
  await MevirFileModel.updateOne(
    { uuid },
    missing ? { $set: { ...received, text: '' }, $unset: { bytes: 1 } } : { $set: { ...received, bytes }, $unset: { text: 1 } },
    { upsert: true },
  )
  return { success: true }
})
