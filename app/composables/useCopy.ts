const COPIED_MS = 2000

/**
 * Copia un texto al portapapeles y dice cuál fue el último copiado.
 * `copied` vuelve a vacío a los dos segundos. Sin portapapeles, `copy` devuelve `false`.
 */
export function useCopy() {
  const copied = ref('')
  let timer: ReturnType<typeof setTimeout> | undefined

  async function copy(value: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(value)
    }
    catch {
      return false
    }
    copied.value = value
    clearTimeout(timer)
    timer = setTimeout(() => {
      copied.value = ''
    }, COPIED_MS)
    return true
  }

  onScopeDispose(() => clearTimeout(timer))

  return { copied, copy }
}
