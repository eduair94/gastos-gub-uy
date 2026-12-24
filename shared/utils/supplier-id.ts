/**
 * El filtro `suppliers` recibe nombres y también ids. Estas funciones los distinguen.
 *
 * El registro escribe el mismo RUT de dos formas: `R/210002980010` hasta 2024 y `R210002980010`
 * desde 2025. Los ids extranjeros llevan país y documento: `X/CHECHE-116.346.864`, `XUSA880062109`.
 */
const SUPPLIER_ID = /^[A-Z]\/.*\d|^(?=(?:\D*\d){5})\S+$/
const RUT_ID = /^(?:R\/?\s*)?(\d{12})\s*$/

/** Si un valor del filtro es un id. Medido el 24-12-2026: ningún nombre real tiene esta forma. */
export function isSupplierId(value: string): boolean {
  return SUPPLIER_ID.test(value)
}

/** Los 12 dígitos de un id con RUT, sin importar la grafía. Cualquier otro id devuelve null. */
export function rutFromSupplierId(supplierId: string): string | null {
  return RUT_ID.exec(supplierId)?.[1] ?? null
}

/**
 * El valor con que el explorador filtra por un proveedor. El RUT solo junta sus dos grafías.
 * Un proveedor sin id legible filtra por nombre.
 */
export function supplierFilterValue(supplierId: string, name: string): string {
  return rutFromSupplierId(supplierId) ?? (isSupplierId(supplierId) ? supplierId : name)
}
