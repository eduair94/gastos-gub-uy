import { createError, defineEventHandler, getRouterParam, setHeader } from 'h3'
import { connectToDatabase, mongoose } from '../../../utils/database'

/**
 * La transcripción de una sesión, tal como la subtituló YouTube: `[{ t, txt }]`, con `t` en segundos.
 *
 * Es texto AUTOMÁTICO del video oficial. Oye mal nombres y cifras, así que quien la cite
 * enlaza el segundo del video, que es la prueba.
 *
 * Existe para los programas que buscan un asunto en la sesión entera. El resumen cuenta
 * unos ocho temas: la sesión de Diputados del 15/12/2026 cambió la Ley de Salud Mental
 * y ese tema no figura.
 */
export default defineEventHandler(async (event) => {
  const videoId = getRouterParam(event, 'videoId')
  if (!videoId || !/^[A-Za-z0-9_-]{6,20}$/.test(videoId)) {
    throw createError({ statusCode: 400, statusMessage: 'videoId inválido' })
  }

  await connectToDatabase()
  if (mongoose.connection.readyState !== 1) {
    throw createError({ statusCode: 503, statusMessage: 'Database connection not ready' })
  }

  const db = mongoose.connection.db!
  // La misma regla que la ficha: una sesión a medio procesar no se publica.
  const [session, transcript] = await Promise.all([
    db.collection('parl_sessions').findOne(
      { videoId, summarizedAt: { $ne: null } },
      { projection: { _id: 0, videoId: 1, chamber: 1, videoTitle: 1, sessionDate: 1 } },
    ),
    db.collection('parl_transcripts').findOne({ videoId }, { projection: { _id: 0, segments: 1 } }),
  ])
  if (!session || !transcript) {
    throw createError({ statusCode: 404, statusMessage: 'Transcripción no encontrada' })
  }

  setHeader(event, 'Cache-Control', 'public, max-age=3600')
  return { success: true, data: { ...session, segments: transcript.segments } }
})
