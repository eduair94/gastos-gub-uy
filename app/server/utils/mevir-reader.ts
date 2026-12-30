import { createError, getHeader, readRawBody, type H3Event } from 'h3'
import { MAX_FILE_BYTES } from '../../../shared/open-calls/mevir-feed'
import { loadRepoEnvKeys } from '../../../shared/utils/repo-env'
import { hashToken, verifyToken } from './api-key'

/**
 * El cuerpo que manda el lector de MEVIR. Sin su clave contesta 401, y sin clave en el servidor también.
 *
 * La clave va en `x-reader-token`: `authorization` y `x-api-key` son de las claves de la API pública.
 */
export async function mevirReaderBody(event: H3Event): Promise<Buffer> {
  loadRepoEnvKeys(['MEVIR_READER_TOKEN'])
  const expected = process.env.MEVIR_READER_TOKEN
  if (!expected || !verifyToken(getHeader(event, 'x-reader-token') ?? '', hashToken(expected))) {
    throw createError({ statusCode: 401, statusMessage: 'Clave inválida' })
  }
  const length = Number(getHeader(event, 'content-length'))
  if (!length || length > MAX_FILE_BYTES) {
    throw createError({ statusCode: 413, statusMessage: 'El cuerpo falta o es muy grande' })
  }
  const body = await readRawBody(event, false)
  if (!body) throw createError({ statusCode: 400, statusMessage: 'Sin cuerpo' })
  return body
}
