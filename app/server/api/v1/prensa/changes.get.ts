import { defineEventHandler, getQuery } from 'h3'
import { PressItemModel } from '../../../../../shared/models/press_item'
import { readChanges } from '../../../utils/changes-feed'
import { PRESS_PROJECTION, readPressFilter } from '../../../utils/press'
import { readDatabase } from '../../../utils/read-database'

/** Los titulares que el archivo vio después de `since`. Ver utils/changes-feed.ts. */
export default defineEventHandler(async (event) => {
  const q = getQuery(event)
  const filter = readPressFilter(q)
  return readDatabase(() => readChanges(PressItemModel, { query: q, clock: 'firstSeenAt', filter, projection: PRESS_PROJECTION }))
})
