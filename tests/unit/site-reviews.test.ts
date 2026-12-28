// Run: npx tsx tests/unit/site-reviews.test.ts
//
// Las opiniones de Trustpilot que muestra la portada: buenas y malas por igual, y ninguna inventada.
import assert from 'node:assert/strict'
import { parseSiteReviews, trustpilotLinks } from '../../shared/site-reviews'

const review = (over: Record<string, unknown> = {}) => ({
  id: 'a', rating: 5, title: 'Muy útil', text: 'Encontré el contrato de mi intendencia.', language: 'es', isPending: false,
  dates: { publishedDate: '2026-12-20T10:00:00.000Z' }, consumer: { displayName: 'Ana' }, ...over,
})
const answer = (reviews: unknown, unit: unknown = { numberOfReviews: 1, trustScore: 4.2 }) =>
  ({ data: { pageProps: { businessUnit: unit, reviews } } })
const texts = (reviews: unknown[]) => parseSiteReviews(answer(reviews))!.latest.map(r => r.text)

assert.deepEqual(parseSiteReviews(answer([review()])), {
  score: 4.2,
  total: 1,
  latest: [{
    id: 'a', author: 'Ana', rating: 5, text: 'Muy útil. Encontré el contrato de mi intendencia.',
    publishedAt: '2026-12-20T10:00:00.000Z', language: 'es',
  }],
})

// Un título cortado con «…» repite el texto.
assert.deepEqual(texts([review({ title: 'Encontré el contrato…' })]), ['Encontré el contrato de mi intendencia.'])
assert.deepEqual(texts([review({ title: '¿Sirve?', text: '' })]), ['¿Sirve?'])

// La mala se muestra igual, y manda la fecha y no el puntaje.
const mixed = parseSiteReviews(answer([
  review({ id: 'buena', dates: { publishedDate: '2026-12-01T00:00:00Z' } }),
  review({ id: 'mala', rating: 1, dates: { publishedDate: '2026-12-22T00:00:00Z' } }),
]))!
assert.deepEqual(mixed.latest.map(r => r.id), ['mala', 'buena'])
assert.equal(mixed.total, 2, 'la cuenta de Trustpilot puede ir atrás de su lista')

// Una opinión ilegible queda afuera sin llevarse a las demás.
const broken = [null, 7, review({ rating: 0 }), review({ rating: 4.5 }), review({ dates: {} }), review({ isPending: true }), review({ title: '', text: ' ' }), review({ id: 3 })]
assert.equal(parseSiteReviews(answer([...broken, review()]))!.latest.length, 1)

// Con más opiniones que lugar se muestran las últimas y se cuentan todas.
const many = parseSiteReviews(answer(Array.from({ length: 20 }, (_, i) => review({ id: `r${i}` })), { numberOfReviews: 40, trustScore: 3 }))!
assert.deepEqual([many.latest.length, many.total], [9, 40])

// Una página sin opiniones no tiene puntaje, aunque Trustpilot mande uno.
assert.deepEqual(parseSiteReviews(answer([], { numberOfReviews: 0, trustScore: 3.5 })), { score: null, total: 0, latest: [] })

// Otra respuesta no es «cero opiniones».
for (const body of [null, 'x', {}, { data: {} }, answer(undefined), answer([], null)]) assert.equal(parseSiteReviews(body), null)

assert.deepEqual(trustpilotLinks('https://conlatuya.checkleaked.cc/'), {
  page: 'https://www.trustpilot.com/review/conlatuya.checkleaked.cc',
  write: 'https://www.trustpilot.com/evaluate/conlatuya.checkleaked.cc',
})

console.log('site-reviews: ok')
