/** Las decisiones del archivo de titulares, sin base ni red. */
import type { IPressItem } from '../models/press_item'
import type { Outlet } from './outlets'
import type { PressNote } from './parse'
import { isPolitical } from './political'
import { terms } from './text'

/** Las filas que faltan. Una nota que ya está no se toca: su primer titular es el que vio el sitio. */
export function newItems(notes: PressNote[], outlet: Outlet, known: ReadonlySet<string>, now: Date): IPressItem[] {
  return notes.filter(n => !known.has(n.url)).map(n => ({
    outletId: outlet.id,
    sourceType: outlet.type,
    title: n.title,
    url: n.url,
    section: n.section,
    publishedAt: n.publishedAt,
    firstSeenAt: now,
    political: outlet.type === 'oficial' || isPolitical(n),
    terms: terms(n.title),
  }))
}

/** Un corte de una hora no es una falla. Un día entero sin lectura buena sí. */
export const STALE_MS = 24 * 60 * 60 * 1000

export function staleOutlets(rows: { outletId: string, since: Date, lastOkAt: Date | null }[], now: Date): string[] {
  return rows.filter(r => now.getTime() - (r.lastOkAt ?? r.since).getTime() > STALE_MS).map(r => r.outletId)
}
