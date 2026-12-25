/**
 * Qué dato trae cada etapa de una compra.
 *
 * El procedimiento y el estado están sólo en las etapas del llamado. El proveedor y el monto están
 * sólo en las de la adjudicación. Medido el 24-12-2026 sobre 2,24 M de publicaciones: ninguna
 * adjudicación informa procedimiento ni estado. Pedir los dos juntos nunca encuentra nada.
 */
const TENDER_STAGES = new Set(['tender', 'tenderUpdate', 'tenderAmendment', 'tenderCancellation'])

/** Si las etapas elegidas dejan afuera todo llamado. Sin etapas elegidas valen todas. */
export function excludesTenderStages(tags: readonly string[]): boolean {
  return tags.length > 0 && !tags.some(tag => TENDER_STAGES.has(tag))
}

/** Las etapas para filtrar por un dato del llamado: las elegidas si lo traen; si no, todas. */
export function stagesForTenderFilter(tags: readonly string[]): string[] {
  return excludesTenderStages(tags) ? [] : [...tags]
}

/**
 * Las etapas que traen el monto de una compra. El ajuste no está: repite su adjudicación, ver award-amounts.ts.
 * Sirve donde el filtro por `tag` necesita su índice, porque con `$ne` Mongo lo recorre casi entero.
 */
export const SPENDING_STAGES = ['award', 'tender']
