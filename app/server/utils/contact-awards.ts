import { confirmedWinners } from '../../../shared/confirmed-winners'
import { rutFromSupplierId, supplierIdsForRut } from '../../../shared/utils/supplier-id'
import { connectToDatabase } from './database'
import { ReleaseModel, SupplierContactModel } from './models'

/** Sólo contiene ganadores con la marca errónea. */
export type ContactAwards = ReadonlySet<string>
let published = { contacts: new Set<string>(), missing: new Map<string, string[]>() }
let pending: Promise<void> | undefined

export function contactAwards(): ContactAwards {
  return published.contacts
}

/** Si ninguna grafía habitual aparece en las compras, el enlace a los contratos necesita el id original. */
export function awardIdsForRut(rut: string): string[] {
  return [...supplierIdsForRut(rut), ...(published.missing.get(rut) ?? [])]
}

async function loadContactAwards() {
  await connectToDatabase()
  const ids = await ReleaseModel.distinct('awards.suppliers.id')
  const winners = await confirmedWinners(ids)
  const result = { contacts: new Set<string>(), missing: new Map<string, string[]>() }
  if (!winners.length) return result

  const known = new Set(ids)
  const missing = new Set(winners.filter(rut => !supplierIdsForRut(rut).some(id => known.has(id))))
  if (missing.size) {
    for (const id of ids) {
      const rut = typeof id === 'string' && rutFromSupplierId(id)
      if (rut && missing.has(rut)) result.missing.set(rut, [...(result.missing.get(rut) ?? []), id])
    }
  }

  const contacts = await SupplierContactModel.find(
    { neverAwarded: true, rut: { $in: winners } },
    { _id: 0, supplierId: 1, rut: 1 },
  ).lean()
  for (const { supplierId, rut } of contacts) {
    if (rutFromSupplierId(supplierId) === rut) result.contacts.add(supplierId)
  }
  return result
}

/** Una descarga conserva la misma versión. Una lectura interrumpida deja la última versión completa. */
export function refreshContactAwards(): Promise<void> {
  pending ??= loadContactAwards()
    .then((next) => { published = next })
    .finally(() => { pending = undefined })
  return pending
}
