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
 * Las grafías de `supplierId` para un RUT. El corpus guarda el mismo RUT de
 * cuatro formas: `R/` + dígitos, la misma con un espacio al final, `R` + dígitos
 * y los dígitos solos. Un `$in` sobre el índice de `supplierId` encuentra todas.
 */
export function supplierIdsForRut(rut: string): string[] {
  return [`R/${rut}`, `R/${rut} `, `R${rut}`, rut]
}

/**
 * Las grafías de un `supplierId` ya escrito. El feed cambió `R/…` por `R…` y `X/…` por `X…` en 2025.
 * Una búsqueda con una sola grafía deja afuera las adjudicaciones del otro período.
 */
export function supplierIdSpellings(id: string): string[] {
  const rut = rutFromSupplierId(id.trim())
  const foreign = /^([A-Z])\/?(.+)$/.exec(id.trim())
  const known = rut ? supplierIdsForRut(rut) : foreign ? [`${foreign[1]}/${foreign[2]}`, `${foreign[1]}${foreign[2]}`] : []
  // El id tal como vino entra siempre: el corpus guarda algunos con un espacio al final.
  return [...new Set([...known, id])]
}

/** Todas las grafías de una lista de `supplierId`, sin repetir. */
export function allSupplierSpellings(ids: readonly string[]): string[] {
  return [...new Set(ids.flatMap(supplierIdSpellings))]
}

/**
 * La clave de una empresa, igual para todas sus grafías. Sirve para agrupar y para contar.
 * No es un id: no la uses para buscar ni para armar un enlace.
 */
export function supplierKey(id: string): string {
  const compact = id.trim().replaceAll('/', '')
  return /^\d{12}$/.test(compact) ? `R${compact}` : compact
}

/** `supplierKey` como expresión de Mongo. Un id nulo da null, como el campo solo. */
export function supplierKeyExpr(id: unknown): Record<string, unknown> {
  return {
    $let: {
      vars: { compact: { $replaceAll: { input: { $trim: { input: { $toString: id } } }, find: '/', replacement: '' } } },
      in: {
        $cond: [
          { $regexMatch: { input: { $ifNull: ['$$compact', ''] }, regex: '^[0-9]{12}$' } },
          { $concat: ['R', '$$compact'] },
          '$$compact',
        ],
      },
    },
  }
}

/**
 * El valor con que el explorador filtra por un proveedor. El RUT solo junta sus dos grafías.
 * Un proveedor sin id legible filtra por nombre.
 */
export function supplierFilterValue(supplierId: string, name: string): string {
  return rutFromSupplierId(supplierId) ?? (isSupplierId(supplierId) ? supplierId : name)
}
