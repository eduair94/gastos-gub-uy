/** Qué se guarda en el archivo de titulares y cuándo un medio cuenta como caído. */
import assert from 'node:assert/strict'
import { newItems, staleOutlets } from '../../shared/press/archive'
import { outletById } from '../../shared/press/outlets'
import { terms } from '../../shared/press/text'

const NOW = new Date('2026-12-31T23:30:00Z')
const note = (url: string, title: string, section: string | null = null) => ({ url, title, section, publishedAt: NOW })
const pais = outletById('el-pais')!

const rows = newItems([note('https://a.uy/1', 'Senado aprobó la ley'), note('https://a.uy/2', 'Ganó Peñarol')], pais, new Set(['https://a.uy/2']), NOW)
assert.deepEqual(rows.map(r => r.url), ['https://a.uy/1'], 'una nota conocida no se vuelve a escribir')
assert.equal(rows[0]!.political, true)
assert.equal(rows[0]!.firstSeenAt, NOW)
assert.equal(newItems([note('https://g.uy/1', 'Barrio Plaza recibirá propuestas')], outletById('presidencia')!, new Set(), NOW)[0]!.political, true, 'lo que publica Presidencia siempre cuenta')

assert.deepEqual(terms('La Cámara de Diputados aprobó la ley, según la Cámara'), ['camara', 'diputados', 'aprobo', 'ley'])

const hours = (n: number) => new Date(NOW.getTime() - n * 3_600_000)
assert.deepEqual(staleOutlets([
  { outletId: 'al-dia', since: hours(500), lastOkAt: hours(1) },
  { outletId: 'caido', since: hours(500), lastOkAt: hours(25) },
  { outletId: 'recien-sumado', since: hours(2), lastOkAt: null },
  { outletId: 'nunca-anduvo', since: hours(30), lastOkAt: null },
], NOW), ['caido', 'nunca-anduvo'])

console.log('✅ test-press-archive')
