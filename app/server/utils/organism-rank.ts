import type { PipelineStage } from 'mongoose'
import { organismLabel } from '../../../shared/organism-body'

/**
 * Ranking de organismos por monto.
 *
 * Agrupa por id y no por nombre: el 24-12-2026 `/pauta` ponía primera, con $ 2.044 M, a la «Dirección
 * General de Secretaría», que son las oficinas centrales de ocho ministerios sumadas.
 */
export function organismRankStages(
  value: unknown, limit: number, at = 'buyer',
): Array<PipelineStage.Group | PipelineStage.Sort | PipelineStage.Limit> {
  return [
    {
      $group: {
        _id: { $ifNull: [`$${at}.id`, `$${at}.name`] },
        id: { $first: `$${at}.id` },
        name: { $first: `$${at}.name` },
        value: { $sum: value },
        count: { $sum: 1 },
      },
    },
    { $sort: { value: -1 } },
    { $limit: limit },
  ]
}

export interface RankedOrganism { id: string | null, name: string, value: number, count: number }

/** Las filas del ranking, con el nombre que distingue a cada oficina. */
export function toRankedOrganisms(
  rows: Array<{ id?: string | null, name?: unknown, value?: number | null, count?: number }> = [],
): RankedOrganism[] {
  return rows.flatMap(({ id, name, value, count }) => typeof name === 'string' && name.trim()
    ? [{ id: id ?? null, name: organismLabel(id, name), value: value ?? 0, count: count ?? 0 }]
    : [])
}
