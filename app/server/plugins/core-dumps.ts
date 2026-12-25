import { disableCoreDumps } from '../../../shared/utils/core-dumps'

/** Un worker que se queda sin memoria no deja un volcado de varios GB en el disco. */
export default defineNitroPlugin(() => {
  if (import.meta.dev || import.meta.prerender) return
  disableCoreDumps()
})
