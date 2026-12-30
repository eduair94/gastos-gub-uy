/** Run: npx tsx tests/unit/pliego-checks.test.ts */
import assert from 'node:assert/strict'
import { readPliegoChecks, writePliegoChecks } from '../../app/utils/pliego-checks'

const data = new Map<string, string>()
const localStorage = {
  getItem: (key: string) => data.get(key) ?? null,
  setItem: (key: string, value: string) => { data.set(key, value) },
  removeItem: (key: string) => { data.delete(key) },
}
Object.assign(globalThis, { window: { localStorage } })

assert.deepEqual(readPliegoChecks('1'), [])
writePliegoChecks('1', ['RUPE activo', 'Garantía'], 1)
writePliegoChecks('2', ['Certificado'], 2)
assert.deepEqual(readPliegoChecks('1'), ['RUPE activo', 'Garantía'])
writePliegoChecks('1', [], 3)
assert.deepEqual(readPliegoChecks('1'), [], 'sin marcas no ocupa lugar')
assert.deepEqual(readPliegoChecks('2'), ['Certificado'])
for (let n = 10; n < 60; n++) writePliegoChecks(String(n), ['x'], n)
assert.equal(Object.keys(JSON.parse([...data.values()][0]!)).length, 40)
assert.deepEqual([readPliegoChecks('59'), readPliegoChecks('2')], [['x'], []], 'quedan los más recientes')
for (const broken of ['{', '[]', 'null', '{"1":{"points":"x"}}', '{"1":{"points":[1,null]}}']) {
  data.set([...data.keys()][0]!, broken)
  assert.deepEqual(readPliegoChecks('1'), [])
}
Object.assign(globalThis, { window: { get localStorage() { throw new Error('SecurityError') } } })
writePliegoChecks('1', ['x'])
assert.deepEqual(readPliegoChecks('1'), [], 'con el almacenamiento bloqueado no falla')
console.log('pliego-checks.test.ts OK')
