/** Una ficha de `supplier_patterns` del mismo RUT que la ficha que se lee. */
export interface OtherSupplierRecord {
  supplierId: string
  totalContracts: number
  totalValue: number
  years?: number[] | undefined
}

/**
 * Agrupa las otras fichas de un RUT por su id sin espacios.
 *
 * TRAMPA: el corpus tiene ids con un espacio al final (`R/214803890012 `). La URL
 * no conserva ese espacio, así que esa ficha no se puede abrir. `linkable` es false
 * cuando el id agrupado es el de la ficha actual: el enlace volvería a la misma página.
 */
export function groupOtherRecords(records: OtherSupplierRecord[], currentId: string): (OtherSupplierRecord & { years: number[], linkable: boolean })[] {
  const current = currentId.trim()
  const groups = new Map<string, OtherSupplierRecord & { years: number[], linkable: boolean }>()
  for (const r of records) {
    const supplierId = r.supplierId.trim()
    const g = groups.get(supplierId) ?? { supplierId, totalContracts: 0, totalValue: 0, years: [], linkable: supplierId !== current }
    g.totalContracts += r.totalContracts ?? 0
    g.totalValue += r.totalValue ?? 0
    g.years = [...new Set([...g.years, ...(r.years ?? [])])].sort((a, b) => a - b)
    groups.set(supplierId, g)
  }
  return [...groups.values()]
}
