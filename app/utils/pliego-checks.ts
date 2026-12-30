import { readStored, writeStored } from './safe-storage'

/**
 * Qué puntos del resumen de un pliego marcó la persona. Vive sólo en su navegador.
 *
 * Se guarda el texto de cada punto y no su posición: un resumen nuevo cambia el orden.
 */
const KEY = 'cltc-pliego-checks'
const MAX_CALLS = 40

type Stored = Record<string, { at: number, points: string[] }>

function readAll(): Stored {
  try {
    const value: unknown = JSON.parse(readStored(KEY) ?? '{}')
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Stored : {}
  }
  catch {
    return {}
  }
}

export function readPliegoChecks(compraId: string): string[] {
  const points = readAll()[compraId]?.points
  return Array.isArray(points) ? points.filter(point => typeof point === 'string') : []
}

/** Conserva los cuarenta llamados más recientes. */
export function writePliegoChecks(compraId: string, points: string[], now = Date.now()): void {
  const { [compraId]: _previous, ...others } = readAll()
  const recent = Object.entries(others).sort(([, a], [, b]) => b.at - a.at).slice(0, MAX_CALLS - 1)
  writeStored(KEY, JSON.stringify(Object.fromEntries(points.length ? [[compraId, { at: now, points }], ...recent] : recent)))
}
