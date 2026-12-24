/**
 * La agenda del día: lo que entró hoy al registro, la cotización, la prensa y los números semanales.
 *
 * UNA SOLA RESPUESTA para toda la página. Son cuatro lecturas baratas y ninguna hace un pedido a un
 * tercero en la ruta de request: el registro sale del índice `tag_1_date_-1`, la cotización de la
 * colección `exchange_rates` que ya mantiene el job del BCU, la prensa de `organism_news` tal cual, y
 * los números del blog de `newsletter_issues`.
 *
 * LO QUE ESTE ENDPOINT NO PUEDE RESPONDER, y por qué la página no lo promete: "qué nota apareció
 * desde ayer". El job de prensa escribe con `$set` del arreglo entero y no hay `firstSeenAt` por
 * ítem, así que sólo se sabe qué está hoy guardado, no qué es nuevo. Devolvemos las notas más
 * recientes POR FECHA DE PUBLICACIÓN DEL MEDIO, que es otra cosa y la página lo dice.
 *
 * EL DÍA SE LLENA DURANTE EL DÍA. Un día hábil cierra con cientos de adjudicaciones y a las 9 de la
 * mañana tiene unas pocas. La página publica el rango que mide `summariseRegistryDays`, nunca uno
 * escrito a mano: el de agosto de 2026 contradecía al gráfico en diciembre.
 * Por eso se devuelve la serie de los últimos catorce días junto al día en curso: un número solo,
 * sin la serie al lado, se lee como una caída cuando es la hora.
 */
import { defineEventHandler } from 'h3'
import { classifyNewsSource } from '../../../../shared/news-source-type'
// `shared/models/index.ts` no reexporta el número semanal; se importa por ruta como en /api/blog.
import { NewsletterIssueModel } from '../../../../shared/models/newsletter_issue'
import { MAX_PLAUSIBLE_RELEASE_UYU } from '../../../../shared/utils/plausible-amount'
import { registrySince, summariseRegistryDays } from '../../../../shared/utils/registry-days'
import { connectToDatabase } from '../../utils/database'
import { ExchangeRateModel, OrganismNewsModel, ReleaseModel } from '../../utils/models'

/** Días de serie diaria. Catorce cubre dos fines de semana, que es lo que explica los ceros. */
const DAYS = 14
/** Últimas adjudicaciones que se listan. Suficiente para dar textura sin volverse un listado. */
const LATEST = 8
/** Notas de prensa que se muestran. El estado normal de esta sección es tener poco. */
const NEWS = 10
/** Artefactos de monto: el mismo techo que usa el resto del sitio. */
const AMOUNT_GUARD = { $gt: 0, $lt: MAX_PLAUSIBLE_RELEASE_UYU }

export default defineEventHandler(async () => {
  await connectToDatabase()
  const now = new Date()
  const since = registrySince(DAYS, now)

  const [daily, latest, fx, press, pressCount, issues] = await Promise.all([
    // Serie diaria. `date` es el momento en que el registro entró al feed, no la fecha de la firma.
    ReleaseModel.aggregate([
      { $match: { tag: 'award', date: { $gte: since } } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$date' } },
          count: { $sum: 1 },
          uyu: { $sum: { $cond: [{ $and: [{ $gt: ['$amount.primaryAmount', AMOUNT_GUARD.$gt] }, { $lt: ['$amount.primaryAmount', AMOUNT_GUARD.$lt] }] }, '$amount.primaryAmount', 0] } },
        },
      },
      { $sort: { _id: -1 } },
    ]).option({ maxTimeMS: 20_000 }),

    ReleaseModel.find({ tag: 'award', date: { $gte: since } })
      .select('id ocid date buyer.name buyer.id awards.suppliers.name awards.suppliers.id amount.primaryAmount tender.title')
      .sort({ date: -1 })
      .limit(LATEST)
      .lean(),

    ExchangeRateModel.find({}).select('month usd ui updatedAt').sort({ month: -1 }).limit(2).lean(),

    // Notas ordenadas por fecha de publicación del medio. No es "lo nuevo": es lo más reciente
    // que hay guardado, que no es lo mismo y la página lo aclara.
    OrganismNewsModel.aggregate([
      { $unwind: '$items' },
      { $match: { 'items.publishedAt': { $ne: null } } },
      { $sort: { 'items.publishedAt': -1 } },
      { $limit: NEWS },
      {
        $project: {
          _id: 0,
          buyerId: 1,
          buyerName: 1,
          title: '$items.title',
          link: '$items.link',
          source: '$items.source',
          publishedAt: '$items.publishedAt',
        },
      },
    ]).option({ maxTimeMS: 20_000 }),

    OrganismNewsModel.aggregate([
      { $unwind: '$items' },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          week: { $sum: { $cond: [{ $gte: ['$items.publishedAt', new Date(now.getTime() - 7 * 864e5)] }, 1, 0] } },
        },
      },
    ]).option({ maxTimeMS: 20_000 }),

    NewsletterIssueModel.find({ status: 'published' })
      .select('weekKey slug title periodStart periodEnd publishedAt eligibleExpenseCount')
      .sort({ periodStart: -1 })
      .limit(3)
      .lean(),
  ])

  const registryDays = summariseRegistryDays(
    (daily as { _id: string, count: number, uyu: number }[]).map(d => ({ day: d._id, count: d.count, uyu: d.uyu })),
    DAYS,
    now,
  )

  return {
    success: true,
    data: {
      registry: {
        ...registryDays,
        latest: (latest as any[]).map(r => ({
          id: r.id,
          ocid: r.ocid,
          date: r.date,
          buyer: r.buyer?.name ?? null,
          buyerId: r.buyer?.id ?? null,
          supplier: r.awards?.[0]?.suppliers?.[0]?.name ?? null,
          supplierId: r.awards?.[0]?.suppliers?.[0]?.id ?? null,
          title: r.tender?.title ?? null,
          uyu: typeof r.amount?.primaryAmount === 'number' ? r.amount.primaryAmount : null,
        })),
      },
      fx: (fx as any[]).map(r => ({ month: r.month, usd: r.usd ?? null, ui: r.ui ?? null, updatedAt: r.updatedAt })),
      press: (press as any[]).map(n => ({
        ...n,
        sourceType: classifyNewsSource(n.source),
      })),
      pressCount: { total: pressCount[0]?.total ?? 0, week: pressCount[0]?.week ?? 0 },
      issues,
    },
  }
})
