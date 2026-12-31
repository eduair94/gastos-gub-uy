import { connectToDatabase, mongoose } from '../../utils/database'
import { PUBLIC_TRACKING } from '../../utils/trackings'

/** Una dirección por tema publicado. El índice `/seguimientos` lo encuentra el escáner de rutas. */
export default defineSitemapEventHandler(async () => {
  await connectToDatabase()
  if (mongoose.connection.readyState !== 1) return []

  const rows = await mongoose.connection.db!.collection('trackings')
    .find(PUBLIC_TRACKING, { projection: { _id: 0, slug: 1, lastEventAt: 1 } })
    .sort({ lastEventAt: -1 })
    .limit(2000)
    .toArray()
  return rows.map(r => ({ loc: `/seguimientos/${r.slug}`, lastmod: r.lastEventAt, changefreq: 'daily' as const, priority: 0.6 }))
})
