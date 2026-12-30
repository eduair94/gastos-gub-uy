import type { RouterConfig } from '@nuxt/schema'
import { START_LOCATION, type RouterScrollBehavior } from 'vue-router'

const withoutSlash = (path: string) => path.replace(/\/$/, '')

const px = (value: string) => Number.parseFloat(value) || 0

/** Dónde empieza un `#ancla`, por debajo de la barra fija. `null` si la página no lo tiene. */
function anchorTop(hash: string): number | null {
  const el = hash && document.getElementById(hash.slice(1))
  if (!el) return null
  const margin = px(getComputedStyle(el).scrollMarginTop) + px(getComputedStyle(document.documentElement).scrollPaddingTop)
  return Math.max(0, el.getBoundingClientRect().top + window.scrollY - margin)
}

/** Lo que se espera a que la lista llegue antes de volver al lugar guardado. */
const RESTORE_MS = 5000

/**
 * Espera a que la página alcance la altura del lugar guardado. Una página `lazy` abre con el esqueleto,
 * que es más corto que la lista. Si el lector mueve la ventana antes, el lugar guardado ya no sirve.
 */
function tallEnough(top: number): Promise<boolean> {
  const root = document.documentElement
  const fits = () => root.scrollHeight - window.innerHeight >= top
  if (fits()) return Promise.resolve(true)
  return new Promise((resolve) => {
    const gestures = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const
    const finish = (restore: boolean) => {
      observer.disconnect()
      clearTimeout(timer)
      gestures.forEach(name => window.removeEventListener(name, moved))
      resolve(restore)
    }
    const moved = () => finish(false)
    const observer = new ResizeObserver(() => fits() && finish(true))
    const timer = setTimeout(() => finish(true), RESTORE_MS)
    gestures.forEach(name => window.addEventListener(name, moved, { passive: true }))
    observer.observe(document.body)
  })
}

/**
 * Dónde queda la ventana después de navegar.
 *
 * NO BORRES NI MUEVAS ESTE ARCHIVO: el comportamiento de Nuxt deja ver un salto. Nuxt espera un cuadro antes de
 * subir, y `scroll-behavior: smooth` de `main.scss` anima esa subida. El lector que tocaba un enlace a
 * mitad de página caía en el pie de la página nueva y la veía subir durante 300 ms. Medido el
 * 30-12-2026 de la ficha de proveedor a `/contracts`: CLS 0,57 en escritorio y 0,82 en teléfono.
 *
 * Al cambiar de página, la ventana sube sin animación y antes del primer pintado de la página nueva.
 * Dentro de la misma página, un `#ancla` conserva la animación de la hoja de estilos.
 *
 * Vive en `app/app/`: el directorio de fuentes es `app/`, y Nuxt busca este archivo en su carpeta `app`.
 * En otro lugar no lo carga y no avisa.
 */
const scrollBehavior: RouterScrollBehavior = (to, from, savedPosition) => {
  if (from === START_LOCATION || withoutSlash(to.path) === withoutSlash(from.path)) {
    // Un filtro no mueve la ventana. Tampoco `#reportar-error`: abre un diálogo, no existe en la página,
    // y el diálogo lo saca de la dirección.
    const top = anchorTop(to.hash || from.hash)
    if (top === null) return from === START_LOCATION && savedPosition ? savedPosition : false
    return savedPosition ?? { left: 0, top: to.hash ? top : 0 }
  }

  const nuxtApp = useNuxtApp()
  const router = useRouter()
  const isCurrent = () => withoutSlash(router.currentRoute.value.path) === withoutSlash(to.path)
  return new Promise((resolve) => {
    // La ventana se mueve acá. vue-router descarta la posición si la página corrigió su consulta al
    // abrir, y `/contracts` lo hace con los enlaces viejos.
    const land = async () => {
      if (isCurrent() && (!savedPosition || await tallEnough(savedPosition.top)) && isCurrent()) {
        const { left, top } = savedPosition ?? { left: 0, top: anchorTop(to.hash) ?? 0 }
        window.scrollTo({ left, top, behavior: 'instant' })
      }
      resolve(false)
    }
    nuxtApp.hooks.hookOnce('page:loading:end', () => {
      // La página vieja sigue en pantalla hasta que termina su transición de salida.
      const leaving = nuxtApp['~transitionPromise']
      if (leaving) leaving.then(land)
      else land()
    })
  })
}

export default { scrollBehavior } satisfies RouterConfig
