import { getQuery, readBody, type H3Event } from 'h3'

/**
 * Un texto que llega en un cuerpo JSON y va a un filtro de Mongo.
 *
 * El tipo de `readBody<{ token?: string }>` no valida nada: `{"token":{"$ne":null}}` llega como
 * objeto y Mongo lo lee como operador. El 24-12-2026 ese cuerpo dio de baja los avisos de una cuenta
 * en `/api/unsubscribe` sin conocer su token.
 */
export function bodyText(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/** El token de una baja: en la URL o en el cuerpo. Vacío si falta o si no es un texto. */
export async function unsubscribeTokenFrom(event: H3Event): Promise<string> {
  const fromQuery = bodyText(getQuery(event).token)
  if (fromQuery) return fromQuery
  const body = await readBody<{ token?: unknown }>(event).catch(() => null)
  return bodyText(body?.token)
}
