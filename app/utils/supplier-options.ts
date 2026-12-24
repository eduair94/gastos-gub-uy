import { supplierFilterValue } from '../../shared/utils/supplier-id'

/** Una fila de `/api/suppliers/autocomplete`. */
export interface SupplierRow { value: string, label: string, meta?: { totalContracts?: number } }

export interface SupplierOption { value: string, name: string, contracts: number }

/** Una opción por proveedor: las dos grafías del mismo RUT suman sus compras en una sola. */
export function supplierOptions(rows: SupplierRow[]): SupplierOption[] {
  const byValue = new Map<string, SupplierOption>()
  for (const row of rows) {
    const value = supplierFilterValue(row.value, row.label)
    const known = byValue.get(value)
    const contracts = row.meta?.totalContracts ?? 0
    if (known) known.contracts += contracts
    else byValue.set(value, { value, name: row.label, contracts })
  }
  return [...byValue.values()]
}
