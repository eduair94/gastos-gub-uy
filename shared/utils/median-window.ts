/** Qué filas leer de una lista ordenada de `n` montos para tener la mediana: una si es impar, dos si es par. */
export function medianWindow(n: number): { skip: number, limit: number } {
  return { skip: Math.floor((n - 1) / 2), limit: n % 2 ? 1 : 2 }
}

/** El promedio, o `null` sin valores. */
export function mean(values: readonly number[]): number | null {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null
}
