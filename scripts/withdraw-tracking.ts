#!/usr/bin/env tsx
/**
 * Retira un seguimiento y deja escrito el motivo. El sitio deja de mostrarlo y no se abre otra vez.
 *
 *   npm run withdraw-tracking -- <slug> "<motivo>"
 */
import { connectToDatabase, disconnectFromDatabase } from '../shared/connection/database'
import { TrackingModel } from '../shared/models'

async function main(): Promise<void> {
  const [slug, reason] = process.argv.slice(2).map(a => a.trim())
  if (!slug || !reason) throw new Error('Uso: npm run withdraw-tracking -- <slug> "<motivo>"')
  await connectToDatabase()
  const done = await TrackingModel.updateOne({ slug }, { $set: { status: 'retirado' }, $push: { rejectedReasons: `Retirado: ${reason}` } })
  if (!done.matchedCount) throw new Error(`No hay un seguimiento «${slug}»`)
  console.log(`Retirado: ${slug}`)
}

main()
  .catch((error) => {
    console.error('❌', error instanceof Error ? error.message : error)
    process.exitCode = 1
  })
  .finally(() => disconnectFromDatabase())
