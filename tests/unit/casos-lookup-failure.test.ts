/**
 * Una ficha de caso que no se pudo buscar no es una ficha que no existe.
 * Hasta el 25-12-2026 una falla de Mongo salía como 404 y Google sacaba la ficha del índice.
 *
 *   npx tsx tests/unit/casos-lookup-failure.test.ts
 */
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import listCasos from '../../app/server/api/casos/index.get'
import { getAnyCasoDef, listCuratedCasoDefs } from '../../app/server/utils/casos'
import { DerivedCasoModel } from '../../shared/models/derived_caso'

const answer = (run: () => Promise<unknown>) => {
  const query = { lean: () => query, maxTimeMS: run }
  DerivedCasoModel.findOne = (() => query) as unknown as typeof DerivedCasoModel.findOne
}

async function main() {
  // La prueba no toca ninguna base: la conexión y la consulta son dobles.
  Object.defineProperty(mongoose.connection, 'readyState', { value: 1 })

  answer(async () => { throw new Error('operation exceeded time limit') })
  await assert.rejects(getAnyCasoDef('ficha-armada'), /time limit/, 'la falla llega a quien llama')
  const curated = listCuratedCasoDefs()[0]!
  assert.equal(await getAnyCasoDef(curated.slug), curated, 'una ficha curada no usa la base')

  answer(async () => null)
  assert.equal(await getAnyCasoDef('no-existe'), null, 'sin fila, la ficha no existe')

  answer(async () => ({ def: { slug: 'ficha-armada' } }))
  assert.deepEqual(await getAnyCasoDef('ficha-armada'), { slug: 'ficha-armada' })

  // El listado de un tema armado: si la base no contesta es un 503, nunca «0 fichas».
  const list = (theme: string) => (listCasos as unknown as (e: unknown) => Promise<{ data: { total: number } }>)({ path: `/api/casos?theme=${theme}` })
  DerivedCasoModel.find = (() => { throw new Error('operation exceeded time limit') }) as unknown as typeof DerivedCasoModel.find
  await assert.rejects(list('gasto-observado'), { statusCode: 503 })
  assert.equal((await list(curated.theme)).data.total > 0, true, 'un tema curado no usa la base')
  assert.equal((await list('no-existe')).data.total, 0, 'un tema inventado sigue vacío')

  console.log('casos-lookup-failure.test OK')
  process.exit(0)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
