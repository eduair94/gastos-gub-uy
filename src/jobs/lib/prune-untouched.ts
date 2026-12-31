/** Lo que hace falta de un modelo de Mongoose para borrar fichas viejas. */
export interface PrunableModel {
  countDocuments(filter: Record<string, unknown>): PromiseLike<number>
  deleteMany(filter: Record<string, unknown>): PromiseLike<{ deletedCount?: number }>
}

/** La parte de la colección que una corrida puede borrar. El 31-12-2026 sobraban 154 de 45.455: el 0,3 %. */
export const MAX_PRUNED_SHARE = 0.02

/**
 * Borra las fichas que la corrida no escribió.
 *
 * El job escribe una ficha por proveedor con adjudicaciones. Cuando el gobierno corrige el id o el
 * monto de una compra, la ficha vieja queda con su último total y la página lo publica como actual.
 * La ficha se recalcula sola en la corrida siguiente si el proveedor vuelve a tener adjudicaciones.
 *
 * Una corrida que escribió de menos no borra nada: `refused` dice cuántas fichas quedaron.
 */
export async function pruneUntouched(
  model: PrunableModel,
  runStart: Date,
  written: number,
): Promise<{ deleted: number, refused: number }> {
  const untouched = { lastUpdated: { $lt: runStart } }
  const stale = await model.countDocuments(untouched)
  if (stale === 0) return { deleted: 0, refused: 0 }
  if (stale > written * MAX_PRUNED_SHARE) return { deleted: 0, refused: stale }
  const { deletedCount } = await model.deleteMany(untouched)
  return { deleted: deletedCount ?? 0, refused: 0 }
}
