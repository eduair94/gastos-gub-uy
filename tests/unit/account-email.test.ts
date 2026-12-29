/**
 * El correo de la cuenta en el buzón del sitio (app/composables/useAccountEmail.ts): aparece con la
 * sesión, no pisa lo escrito y no deja el de la cuenta anterior.
 */
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

// `vue` es dependencia de `app/`, no de la raíz.
const appRequire = createRequire(resolve(__dirname, '../../app/package.json'))
const { nextTick, ref, watch } = appRequire('vue')

const user = ref(null)
Object.assign(globalThis, { watch, useAuth: () => ({ user }) })

async function session(email: string | null) {
  user.value = email ? { email } : null
  await nextTick()
}

async function main(): Promise<void> {
  const { useAccountEmail } = await import('../../app/composables/useAccountEmail')
  const form = () => {
    const email = ref('')
    useAccountEmail(email)
    return email
  }

  await session('ana@example.com')
  assert.equal(form().value, 'ana@example.com', 'con la sesión abierta, viene cargado')

  await session(null)
  const late = form()
  assert.equal(late.value, '', 'sin sesión, vacío')
  await session('ana@example.com')
  assert.equal(late.value, 'ana@example.com', 'la sesión llega con el formulario abierto')
  await session('beto@example.com')
  assert.equal(late.value, 'beto@example.com', 'cambia con la cuenta')
  await session(null)
  assert.equal(late.value, '', 'al salir no queda el de la cuenta anterior')

  const typed = form()
  typed.value = 'otra@example.com'
  await session('ana@example.com')
  assert.equal(typed.value, 'otra@example.com', 'lo escrito a mano no se pisa')
  await session(null)
  assert.equal(typed.value, 'otra@example.com', 'ni al salir')

  await session('ana@example.com')
  const cleared = form()
  cleared.value = ''
  await session('beto@example.com')
  assert.equal(cleared.value, '', 'vaciado a mano, sigue vacío')

  console.log('account-email: ok')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
