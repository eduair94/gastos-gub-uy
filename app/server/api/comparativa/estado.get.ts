import { createError, defineEventHandler } from 'h3'
import { DISMISSED_HOSTS, PROVIDERS, USD_UYU_REF } from '../../../data/comparativa-alertas'
import type { ITenderService } from '../../../../shared/models'
import { DOWN_AFTER, hostOf, isKnownHost } from '../../../../shared/tender-services'
import { connectToDatabase, mongoose } from '../../utils/database'
import { loadRateTable } from '../../utils/rates'
import { TOO_SLOW, within } from '../../utils/within'

/** La página espera esta respuesta para salir. Sin base, el driver tarda diez segundos en rendirse. */
const WAIT_MS = 3000

async function load() {
  await connectToDatabase()
  return Promise.all([
    mongoose.connection.db!.collection<ITenderService>('tender_services')
      .find({ kind: { $in: ['listed', 'found'] } }).sort({ firstSeenAt: -1 }).toArray(),
    loadRateTable(),
  ])
}

/**
 * El último control automático de los servicios de `/comparativa`.
 *
 * Lo escribe `src/jobs/check-tender-services.ts`. Una falla es un 503, que la caché no guarda. La página
 * muestra entonces las fichas con la fecha en que las leyó una persona.
 */
export default defineEventHandler(async () => {
  try {
    const loaded = await within(load(), WAIT_MS)
    if (loaded === TOO_SLOW) throw new Error('la base no contesta')
    const [rows, rates] = loaded
    const lastMonth = Object.keys(rates.byMonth).filter(month => rates.byMonth[month]?.usd).sort().at(-1)
    const listed = rows.filter(r => r.kind === 'listed')
    // Una ficha corregida ya no espera el precio viejo: su aviso se va con el deploy.
    const expected = new Map(PROVIDERS.map(p => [p.id, p.priceCheck?.prices ?? []]))
    const changed = (r: ITenderService) => r.missingPrices.some(price => expected.get(r.key)?.includes(price))
    // Una ficha nueva o un descarte a mano saca al detectado sin esperar al job.
    const known = [...PROVIDERS.map(p => hostOf(p.url)), ...DISMISSED_HOSTS]
    return {
      success: true,
      data: {
        checkedAt: listed.map(r => r.checkedAt.toISOString()).sort().at(-1) ?? null,
        usdUyu: (lastMonth && rates.byMonth[lastMonth]?.usd) || USD_UYU_REF,
        services: Object.fromEntries(listed.map(r => [r.key, {
          down: r.failedChecks >= DOWN_AFTER,
          up: r.failedChecks === 0,
          priceChanged: changed(r),
          newPrices: changed(r) ? r.newPrices : [],
        }])),
        found: rows.filter(r => r.kind === 'found' && r.failedChecks < DOWN_AFTER && !isKnownHost(r.key, known))
          .map(r => ({ host: r.key, url: r.url, name: r.name ?? r.key, quote: r.quote ?? '', price: r.price, since: r.firstSeenAt.toISOString() })),
      },
    }
  }
  catch (error) {
    throw createError({ statusCode: 503, statusMessage: 'El control automático no está disponible', cause: error })
  }
})
