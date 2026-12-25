import { SpendingTrendModel } from '../../utils/models'
import { connectToDatabase } from '../../utils/database'
import { isIndexableYear } from '../../utils/spending-year'

/**
 * One URL per annual review at /gastos/[year]. See buyers.ts for why this is
 * its own named source.
 *
 * Los mismos años que la página deja indexar: ver `isIndexableYear`. Queda afuera 2002, que no tiene año
 * anterior, y un año que recién empieza.
 */
export default defineSitemapEventHandler(async () => {
  await connectToDatabase()

  const years = await SpendingTrendModel
    .find({ bridge: { $ne: null } })
    .select('year partial releases bridge calculatedAt')
    .sort({ year: -1 })
    .lean()

  return years.filter((y: any) => isIndexableYear(y)).map((y: any) => ({
    loc: `/gastos/${y.year}`,
    // Un año cerrado no tiene fecha de cambio propia: `calculatedAt` es la de la última corrida.
    lastmod: y.partial ? (y.calculatedAt ?? undefined) : undefined,
    // The running year keeps changing; a closed year does not.
    changefreq: (y.partial ? 'daily' : 'yearly') as 'daily' | 'yearly',
    priority: y.partial ? 0.7 : 0.6,
  }))
})
