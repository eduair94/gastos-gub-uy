/** Borrar la cuenta alcanza a todas las colecciones que guardan de quién es una fila. */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { mongoose } from '../../shared/connection/database'
import { EmailSuppressionModel } from '../../shared/models/email_suppression'
import { UserModel } from '../../shared/models/user'
import { deleteAccount, releaseEmail } from '../../app/server/utils/delete-account'

const root = join(__dirname, '../..')
const code = readFileSync(join(root, 'app/server/utils/delete-account.ts'), 'utf8')
const models = readdirSync(join(root, 'shared/models')).filter(file =>
  /^\s+(?:userId|subscriptionId): \{ type: String/m.test(readFileSync(join(root, 'shared/models', file), 'utf8')))

assert.ok(models.length >= 9, `sólo encontré ${models.length} modelos con dueño`)
for (const file of models) {
  const name = /export const (\w+Model)\b/.exec(readFileSync(join(root, 'shared/models', file), 'utf8'))?.[1]
  const uses = code.split(new RegExp(`\\b${name}\\b`)).length - 1
  assert.ok(uses >= 2, `deleteAccount no toca ${name} (${file})`)
}

// Cada paso falla una vez. Después de cada fallo la persona tiene documento y cuenta: puede repetir el pedido.
type Step = (...args: unknown[]) => unknown
let failAt = 0
let step = 0
let account: Record<string, unknown> | null = null
let firebase = true
let contact = true
const run = (work: () => unknown = () => ({})) => {
  if (++step === failAt) throw new Error(`falla el paso ${step}`)
  return work()
}
/** Una consulta de Mongoose que no llega a la base: contesta al `await` y a `.lean()`. */
const query = (work?: () => unknown) => {
  const q = { select: () => q, lean: () => q, then: (ok: Step, no: Step) => Promise.resolve().then(() => run(work)).then(ok, no) }
  return q
}
const stub = (target: object, name: string, fn: Step) => Object.defineProperty(target, name, { value: fn, configurable: true, writable: true })

for (const model of Object.values(mongoose.models)) {
  for (const name of ['updateOne', 'updateMany', 'deleteMany']) stub(model, name, () => query())
  stub(model, 'find', () => query(() => []))
  stub(model, 'exists', () => query(() => (contact ? { _id: 1 } : null)))
}
stub(UserModel, 'findOne', () => query(() => account))
stub(UserModel, 'findOneAndDelete', () => query(() => {
  const removed = account
  account = null
  return removed
}))
stub(UserModel, 'deleteOne', () => query(() => {
  account = null
}))
stub(UserModel.collection, 'updateOne', async (_filter, update) => {
  account ??= (update as { $setOnInsert: Record<string, unknown> }).$setOnInsert
})
const suppressed: unknown[] = []
stub(EmailSuppressionModel, 'updateOne', filter => query(() => suppressed.push((filter as { email: string }).email)))

const reset = (emailVerified = true) => {
  account = { uid: 'u', email: 'a@b.uy', emailVerified }
  firebase = true
  step = 0
  suppressed.length = 0
}
const auth = { deleteUser: async () => { run(() => { firebase = false }) } }

async function main() {
  reset()
  await deleteAccount('u', auth)
  const steps = step
  assert.ok(steps >= 14, `sólo ${steps} pasos`)
  assert.deepEqual([account, firebase, suppressed], [null, false, ['a@b.uy']])

  for (failAt = 1; failAt <= steps; failAt++) {
    reset()
    await assert.rejects(deleteAccount('u', auth), /falla el paso/)
    // El último paso sólo limpia: la cuenta ya no está en ningún lado.
    if (failAt === steps) assert.deepEqual([account, firebase], [null, false])
    else assert.ok(account && firebase, `el paso ${failAt} deja a la persona sin documento o sin cuenta`)
    step = steps
    await deleteAccount('u', auth)
    assert.deepEqual([account, firebase], [null, false], `el paso ${failAt} no se puede repetir`)
  }
  failAt = 0

  // Firebase ya no la tiene: el pedido termina bien.
  reset()
  await deleteAccount('u', { deleteUser: async () => { throw Object.assign(new Error('no'), { code: 'auth/user-not-found' }) } })
  assert.equal(account, null)

  // La pestaña que recarga en el medio no deja un documento sin dueño.
  reset()
  await deleteAccount('u', { deleteUser: async () => { account = { uid: 'u', email: 'a@b.uy' } } })
  assert.equal(account, null)

  // Un correo ocupado se suelta sólo si Firebase confirma que esa cuenta no existe.
  const noUser = Object.assign(new Error('no'), { code: 'auth/user-not-found' })
  const owner = (getUser: () => Promise<unknown>) => ({ getUser, deleteUser: async () => { throw noUser } }) as unknown as Parameters<typeof releaseEmail>[2]
  reset()
  await releaseEmail('a@b.uy', 'nueva', owner(async () => ({ uid: 'u' })))
  assert.ok(account, 'borró la cuenta de alguien que sí existe')
  await assert.rejects(releaseEmail('a@b.uy', 'nueva', owner(async () => { throw new Error('sin red') })), /sin red/)
  assert.ok(account, 'borró una cuenta sin saber si existe')
  await releaseEmail('a@b.uy', 'nueva', owner(async () => { throw noUser }))
  assert.equal(account, null)

  // Un correo sin confirmar puede ser de otra persona, y uno que no es de un proveedor no hace falta guardarlo.
  reset(false)
  await deleteAccount('u', auth)
  assert.deepEqual(suppressed, [])
  contact = false
  reset()
  await deleteAccount('u', auth)
  assert.deepEqual(suppressed, [])

  console.log(`PASS delete-account (${models.length} colecciones, ${steps} pasos que fallan)`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
