/**
 * El único acceso a `localStorage` y `sessionStorage`.
 *
 * CUIDADO: con las cookies bloqueadas, Chrome lanza un SecurityError al LEER `window.localStorage`.
 * Un `onMounted` sin `try` alcanzaba para que todas las páginas mostraran «Algo salió mal».
 * Sin almacenamiento, el sitio funciona y sólo olvida las preferencias.
 */
type StorageArea = 'localStorage' | 'sessionStorage'

export function readStored(key: string, area: StorageArea = 'localStorage'): string | null {
  try {
    return window[area].getItem(key)
  }
  catch {
    return null
  }
}

/** Guarda `value`, o borra la clave si es `null`. Devuelve si pudo. */
export function writeStored(key: string, value: string | null, area: StorageArea = 'localStorage'): boolean {
  try {
    if (value === null) window[area].removeItem(key)
    else window[area].setItem(key, value)
    return true
  }
  catch {
    return false
  }
}
