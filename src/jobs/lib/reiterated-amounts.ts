/**
 * El monto vigente de las compras reiteradas.
 *
 * `reiteracion_docs` copia el monto al bajar el documento. El corrector de totales y la reparación de
 * monedas cambian el release después, y la copia queda vieja: la ficha de la compra 1154329 siguió
 * diciendo $ 392.400 millones por un alambrado de $ 820.652.
 */
import { ReleaseModel } from '../../../shared/models/release'
import { MAX_PLAUSIBLE_RELEASE_UYU } from '../../../shared/utils/plausible-amount'
import { supplierShares } from '../../../shared/utils/award-amounts'

interface ReiteratedRow { ocid: string, primaryAmount: number | null }

/** `shares` es lo que ganó cada empresa, por el id del feed. `awardedAt` es la adjudicación, no la publicación. */
export type WithCurrentAmount<T> = T & { shares: Record<string, number>, awardedAt: Date | null }

// `awards.date` es texto en 53.572 adjudicaciones de 2025, las del archivo anual: por eso `new Date`.
export async function withCurrentAmounts<T extends ReiteratedRow>(rows: T[]): Promise<Array<WithCurrentAmount<T>>> {
  const releases = await ReleaseModel.aggregate<{ _id: string, amount: number, date?: Date | string | null, shares: Array<{ id?: string, value: number }> }>([
    { $match: { ocid: { $in: rows.map(r => r.ocid) }, tag: 'award' } },
    { $sort: { date: -1, _id: -1 } },
    { $group: { _id: '$ocid', amount: { $first: '$amount.primaryAmount' }, date: { $first: { $max: '$awards.date' } }, shares: { $first: supplierShares('$amount.primaryAmount') } } },
  ]).allowDiskUse(true)
  const byOcid = new Map(releases.map(r => [r._id, r]))
  return rows.map((row) => {
    const current = byOcid.get(row.ocid)
    // Sobre el tope el monto es un error de carga, y ninguna ficha puede afirmarlo.
    const known = current && current.amount > 0 && current.amount <= MAX_PLAUSIBLE_RELEASE_UYU
    const shares: Record<string, number> = {}
    if (known) for (const s of current.shares) if (s.id) shares[s.id] = (shares[s.id] ?? 0) + s.value
    return { ...row, primaryAmount: known ? current.amount : null, shares, awardedAt: current?.date ? new Date(current.date) : null }
  })
}
