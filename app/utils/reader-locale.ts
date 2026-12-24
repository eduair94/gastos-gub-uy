import { unref } from 'vue'

/**
 * El idioma del lector para las funciones que dan formato a números y fechas.
 *
 * Esas funciones se llaman desde cientos de plantillas y no reciben el idioma. En `/en` escribían
 * «$ 516.393»: un angloparlante lee quinientos dieciséis pesos. En `/en` va el formato de `en-GB`.
 *
 * El idioma sale de la app de Nuxt en curso, que en el servidor es la de ese pedido. Fuera de una
 * app (un test, Nitro) vale `es-UY`.
 */
export type ReaderLocale = 'es-UY' | 'en-GB'

let forced: string | undefined

const toTag = (locale: unknown): ReaderLocale => locale === 'en' ? 'en-GB' : 'es-UY'

export function readerLocale(): ReaderLocale {
  if (forced !== undefined) return toTag(forced)
  // Nuxt auto-importa `tryUseNuxtApp`. En un test no existe.
  if (typeof tryUseNuxtApp === 'undefined') return 'es-UY'
  const i18n = tryUseNuxtApp()?.$i18n as { locale?: unknown } | undefined
  return toTag(unref(i18n?.locale))
}

/**
 * Corre `fn` con un idioma dado. El `<head>` se resuelve en el servidor fuera de la app, y ahí
 * `readerLocale()` no la encuentra. `fn` es síncrona: dos pedidos no se mezclan.
 */
export function withReaderLocale<T>(locale: string, fn: () => T): T {
  const previous = forced
  forced = locale
  try {
    return fn()
  }
  finally {
    forced = previous
  }
}
