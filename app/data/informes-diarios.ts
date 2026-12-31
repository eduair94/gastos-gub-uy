/**
 * Los informes diarios de gasto público. Cada uno es un archivo `docs/informes-diarios/AAAA-MM-DD.md`.
 *
 * PUBLICAR UN INFORME ES AGREGAR SU ARCHIVO EN `master`: el deploy lo incluye en el build.
 */
const files = import.meta.glob<string>('../../docs/informes-diarios/*.md', { query: '?raw', import: 'default' })

const byDay = new Map(Object.entries(files).map(([path, load]) => [path.slice(path.lastIndexOf('/') + 1, -3), load]))

/** Las fechas publicadas, de la más nueva a la más vieja. */
export const informeDays: string[] = [...byDay.keys()].sort().reverse()

/** El titular y el cuerpo de un informe, o `null` si la fecha no tiene informe. */
export async function loadInforme(day: string): Promise<{ titular: string, body: string } | null> {
  const source = await byDay.get(day)?.()
  if (!source) return null
  const titular = /^\*\*Titular\.\*\*\s*(.+)$/m.exec(source)
  return {
    titular: titular?.[1] ?? day,
    body: source.replace(/^# .+$/m, '').replace(titular?.[0] ?? '', '').trim(),
  }
}
