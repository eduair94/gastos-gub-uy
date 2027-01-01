/** Qué entra en la cronología de un seguimiento, y cómo cambia de estado. */
import assert from 'node:assert/strict'
import { distinctiveTerms, mergeEvents, noteEvent, noteMatches, statusFor, voteEvent, voteMatches } from '../../shared/press/match'
import { CURATED_TRACKINGS } from '../../shared/press/seed'
import { LEY_COMPETITIVIDAD as LAW } from '../../shared/press/seed/ley-competitividad'
import { advance, withStored } from '../../shared/press/update'

const matches = (title: string, section: string | null = null) => noteMatches({ title, section }, LAW.matchTerms)

assert.ok(matches('Senado sancionó la Ley de Competitividad'))
assert.ok(matches('Oddone y el segundo importador: qué cambia con la reglamentación'))
assert.ok(matches('Los importadores subsiguientes tendrán un registro aparte'))
assert.ok(!matches('La industria perdió competitividad en noviembre'), 'una sola palabra no alcanza')
assert.ok(!matches('Diputados aprobó la ley de registro de mascotas'), 'sin una palabra rara no entra')
assert.ok(!matches('Milei celebra la ley de competitividad', 'mundo'), 'otro país')
assert.ok(!matches('Condenan a un importador por violar la ley'), 'tema excluido')

assert.ok(voteMatches('Proyecto de ley de competitividad y reducción del costo de vida', LAW))
assert.ok(!voteMatches('Competitividad de la ley', LAW), 'una votación pide tres palabras')
assert.ok(voteMatches('Modificación de la Ley 20.468', { lawNumber: '20468', matchTerms: [] }))
assert.ok(!voteMatches('Ley 120.468', { lawNumber: '20468', matchTerms: [] }))

const share: Record<string, number> = { decreto: 0.05, vivienda: 0.02, cooperativas: 0.001, gobierno: 0.1, 2027: 0 }
assert.deepEqual(distinctiveTerms('Decreto del gobierno sobre cooperativas de vivienda 2027', t => share[t] ?? 0, 3), [
  { term: 'cooperativas', rare: true }, { term: 'vivienda', rare: false },
], '«decreto» y «gobierno» no distinguen un tema')

const at = (iso: string) => new Date(iso)
const NOW = at('2027-01-05T12:00:00Z')
const note = (url: string, title: string, publishedAt: string) =>
  ({ outletId: 'la-diaria', sourceType: 'prensa' as const, title, url, section: null, publishedAt: at(publishedAt), firstSeenAt: at(publishedAt) })

const first = note('https://a.uy/1', 'La ley de competitividad ya rige', '2027-01-02T12:00:00Z')
const merged = mergeEvents([noteEvent(first)], [noteEvent({ ...first, title: 'Otro titular' }), noteEvent(note('https://a.uy/2', 'x', '2027-01-04T12:00:00Z'))])
assert.deepEqual(merged.map(e => [e.key, e.text]), [['https://a.uy/2', 'x'], ['https://a.uy/1', 'La ley de competitividad ya rige']], 'sin repetir, y gana el texto ya publicado')

// Una nota que ya respalda un hecho escrito no vuelve a entrar como titular.
const cited = note(LAW.events.find(e => e.key.endsWith('diputados-general'))!.sources[0]!.url, 'Diputados aprobó la ley de competitividad', '2026-12-08T22:00:00Z')
const session = { videoId: 'abc', chamber: 'senadores' as const, sessionDate: at('2026-12-15T15:00:00Z'), votes: [
  { t: 61.4, inFavor: 23, present: 27, result: 'afirmativa' as const, majority: 'simple' as const, subject: 'Ley de competitividad y reducción del costo de vida', scope: 'general' as const },
  { t: 90, inFavor: 27, present: 27, result: 'afirmativa' as const, majority: 'unanimidad' as const, subject: 'Licencia de un senador', scope: 'tramite' as const },
] }
const next = advance(LAW, [first, cited, note('https://a.uy/3', 'Llueve en Salto', '2027-01-03T12:00:00Z')], [session], NOW)
assert.equal(next.events.length, LAW.events.length + 2)
assert.equal(next.events[0]!.key, 'https://a.uy/1')
assert.equal(next.lastEventAt.toISOString(), '2027-01-02T12:00:00.000Z')
assert.equal(next.checkedAt, NOW)
const vote = next.events.find(e => e.kind === 'votacion')!
assert.match(vote.text, /^Cámara de Senadores: 23 votos en 27\./)
assert.equal(vote.sources[0]!.url, 'https://www.youtube.com/watch?v=abc&t=61s')

// El ingreso del proyecto es un trámite. No entra, y sale si una corrida anterior lo había sumado.
const entry = { t: 30, inFavor: 29, present: 29, result: 'afirmativa' as const, majority: 'unanimidad' as const, subject: 'entrada de proyecto de ley "competitividad y reducción del costo de vida', scope: 'tramite' as const }
const withEntry = { ...session, votes: [entry, ...session.votes] }
const wrong = { ...next, events: [...next.events, voteEvent(withEntry, entry)] }
assert.deepEqual(advance(wrong, [], [withEntry], NOW).events.map(e => e.key), next.events.map(e => e.key))
assert.equal(voteEvent(session, entry).text, 'Cámara de Senadores: 29 votos en 29. Entrada de proyecto de ley "competitividad y reducción del costo de vida"', 'mayúscula y comilla cerrada')

// La corrida siguiente mira sólo lo que el archivo vio después.
assert.equal(advance(next, [note('https://a.uy/4', 'Ley de competitividad', '2027-01-03T12:00:00Z')], [session], NOW).events.length, next.events.length)

// El repo manda en los textos y la base en lo que sumó el código.
const corrected = withStored({ ...LAW, events: LAW.events.slice(1) }, next)
assert.equal(corrected.events.length, next.events.length - 1)
assert.equal(withStored(LAW, { ...next, status: 'retirado' }).status, 'retirado', 'el deploy no republica un tema retirado')

assert.equal(statusFor('publicado', at('2026-10-01T00:00:00Z'), NOW), 'cerrado')
assert.equal(statusFor('cerrado', at('2027-01-01T00:00:00Z'), NOW), 'publicado')
assert.equal(statusFor('retirado', NOW, NOW), 'retirado')

for (const t of CURATED_TRACKINGS) {
  assert.match(t.slug, /^[a-z0-9-]+$/)
  assert.equal(new Set(t.events.map(e => e.key)).size, t.events.length)
  assert.ok(t.unknowns.length, 'todo seguimiento dice qué falta saber')
  assert.equal(t.lastEventAt.getTime(), Math.max(...t.events.map(e => e.date.getTime())))
  for (const e of t.events) assert.ok(e.sources.length && e.sources.every(s => s.url.startsWith('https://') && !s.url.includes('parlamento.gub.uy')), e.key)
}

console.log('✅ test-press-trackings')
