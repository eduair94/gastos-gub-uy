import { createError, defineEventHandler } from 'h3'
import accountsFile from '../../../data/public-accounts.json'
import { MACRO_SOURCE, MACRO_URUGUAY } from '../../../../shared/macro-uruguay'
import { BUYERS_OUTSIDE_MEF, coverageOf, type PublicAccountsFile, summarizeSpending } from '../../../../shared/public-accounts'
import { connectToDatabase } from '../../utils/database'
import { OrganismGroupStatsModel, SpendingTrendModel } from '../../utils/models'

/**
 * Public income, public spending and the share of it this site shows — /analytics/cuentas-publicas.
 *
 * The State's accounts come from a committed file (MEF). The share needs one more figure per year: what
 * buyers INSIDE the MEF universe awarded. That is the yearly total of `spending_trend` minus the
 * departmental governments and the buyers of BUYERS_OUTSIDE_MEF, both in `organism_group_stats`. Two
 * small precomputed collections; nothing is aggregated on the request path.
 */
const accounts = accountsFile as PublicAccountsFile

async function visibleByYear(): Promise<Map<number, number>> {
  const [trend, groups] = await Promise.all([
    SpendingTrendModel.find({}, { year: 1, nominalUyu: 1 }).lean(),
    OrganismGroupStatsModel.find({}, { 'groupKey': 1, 'members.key': 1, 'members.byYear': 1 }).lean(),
  ])
  const visible = new Map<number, number>(trend.map(y => [y.year, y.nominalUyu]))
  // Without the groups the subtraction would be zero and the share would come out inflated.
  if (!groups.length) return new Map()
  for (const group of groups) {
    for (const member of group.members) {
      if (group.groupKey !== 'intendencias' && !BUYERS_OUTSIDE_MEF.has(member.key)) continue
      for (const y of member.byYear ?? []) {
        if (visible.has(y.year)) visible.set(y.year, visible.get(y.year)! - y.total)
      }
    }
  }
  return visible
}

export default defineEventHandler(async () => {
  try {
    await connectToDatabase()
    const visible = await visibleByYear()
    const gdp = new Map(MACRO_URUGUAY.map(y => [y.year, y.gdpNominalUyu]))

    return {
      success: true,
      data: {
        source: accounts.source,
        gdpSource: { name: MACRO_SOURCE.name, url: MACRO_SOURCE.indicators.gdpNominalUyu },
        years: accounts.years.map(y => ({
          ...y,
          partial: y.months < 12,
          gdpNominalUyu: gdp.get(y.year) ?? null,
          spending: summarizeSpending(y),
          coverage: coverageOf(y, visible.get(y.year)),
        })),
      },
    }
  }
  catch (error: any) {
    if (error?.statusCode) throw error
    console.error('Error reading public accounts:', error)
    throw createError({ statusCode: 500, statusMessage: 'Failed to read public accounts' })
  }
})
