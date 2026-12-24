import { SupplierPatternModel } from './models'
import { mainSupplierRecord, supplierIdsForRut } from './query'

/** Las fichas de `supplier_patterns` de una lista de RUT, en todas sus grafías. */
export async function fetchSupplierRecords(ruts: string[]) {
  if (!ruts.length) return []
  return SupplierPatternModel.find({
    supplierId: { $in: ruts.flatMap(supplierIdsForRut) },
  }).lean()
}

/**
 * Agrega a cada oferente el `supplierId` de su ficha, o null si no tiene.
 *
 * `call_bidders` guarda el RUT como 12 dígitos y ninguna ficha usa esa grafía.
 * El 22-12-2026 los 9.311 oferentes con RUT enlazaban a un 404. Un oferente sin
 * ficha nunca ganó una compra: la UI muestra su nombre sin enlace.
 */
export async function attachSupplierIds<T extends { rut?: string | null }>(bidders: T[]): Promise<(T & { supplierId: string | null })[]> {
  const ruts = [...new Set(bidders.map(b => b.rut).filter((r): r is string => Boolean(r)))]
  const records = ruts.length
    ? await SupplierPatternModel.find(
      { supplierId: { $in: ruts.flatMap(supplierIdsForRut) } },
      { _id: 0, supplierId: 1, totalContracts: 1 },
    ).lean()
    : []
  return bidders.map(b => ({
    ...b,
    supplierId: b.rut ? mainSupplierRecord(records, b.rut)?.supplierId.trim() ?? null : null,
  }))
}
