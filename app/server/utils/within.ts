export const TOO_SLOW = Symbol('too-slow')

/** El resultado de `work`, o `TOO_SLOW` si no llega en `ms`. El trabajo sigue: esto sólo deja de esperarlo. */
export async function within<T>(work: Promise<T>, ms: number): Promise<T | typeof TOO_SLOW> {
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<typeof TOO_SLOW>((resolve) => {
    timer = setTimeout(resolve, ms, TOO_SLOW)
  })
  // Si el tope gana, el rechazo tardío ya no tiene quién lo escuche.
  work.catch(() => {})
  try {
    return await Promise.race([work, timeout])
  }
  finally {
    clearTimeout(timer)
  }
}
