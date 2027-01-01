import { contactAwards, refreshContactAwards } from '../utils/contact-awards'

/** Cada proceso cruza el padrón en segundo plano. El directorio no espera al RUPE ni al cruce. */
export default defineNitroPlugin((nitroApp) => {
  if (import.meta.prerender) return
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  async function refresh() {
    let minutes = 60
    const start = Date.now()
    try {
      await refreshContactAwards()
      console.info(`[contacts] ${contactAwards().size} adjudicatarios del RUPE en ${Date.now() - start} ms`)
    }
    catch (error) {
      minutes = 1
      console.error('[contacts] Falló el cruce de adjudicaciones. Se conserva la última lectura.', error)
    }
    if (!stopped) {
      timer = setTimeout(refresh, minutes * 60_000)
      timer.unref()
    }
  }
  nitroApp.hooks.hook('close', () => {
    stopped = true
    clearTimeout(timer)
  })
  void refresh()
})
