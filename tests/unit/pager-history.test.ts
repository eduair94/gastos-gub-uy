/**
 * El botón «Atrás» del navegador vuelve a la página anterior de la lista.
 *
 * Usa vue-router de verdad, en memoria, y una vista mínima que hace lo mismo que las del sitio:
 * guarda la página en un `ref` y reescribe su URL con `replace` cada vez que cambia.
 */
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

// `vue` y `vue-router` son dependencias de `app/`, no de la raíz.
const appRequire = createRequire(resolve(__dirname, '../../app/package.json'))
const { computed, effectScope, nextTick, reactive, ref, watch } = appRequire('vue')
const { createMemoryHistory, createRouter } = appRequire('vue-router')

const settle = async () => {
  for (let i = 0; i < 5; i++) {
    await new Promise(done => setTimeout(done, 0))
    await nextTick()
  }
}

async function main(): Promise<void> {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: ['/', '/lista', '/otra'].map(path => ({ path, component: {} })),
  })
  const route = reactive({
    path: computed(() => router.currentRoute.value.path),
    query: computed(() => router.currentRoute.value.query),
  })
  Object.assign(globalThis, { useRoute: () => route, useRouter: () => router, watch })
  const { usePagerHistory } = await import('../../app/composables/usePagerHistory')

  const at = () => router.currentRoute.value.fullPath
  await router.push('/')
  await router.push('/lista?q=toner')

  // La vista: `page` es suyo, y su URL sale de su estado.
  const page = ref(1)
  const scope = effectScope()
  const pager = scope.run(() => {
    watch(page, () => {
      void router.replace({ query: { q: 'toner', ...(page.value > 1 ? { page: String(page.value) } : {}) } })
    })
    return usePagerHistory({
      page: () => page.value,
      queryKey: () => 'page',
      change: (value) => { page.value = value },
    })
  })!

  await pager.visit(2, '/lista?q=toner&page=2')
  await settle()
  await pager.visit(3, '/lista?q=toner&page=3')
  await settle()
  assert.equal(page.value, 3)
  assert.equal(at(), '/lista?q=toner&page=3')

  router.back()
  await settle()
  assert.equal(page.value, 2, '«Atrás» vuelve a la página 2')
  assert.equal(at(), '/lista?q=toner&page=2')

  router.back()
  await settle()
  assert.equal(page.value, 1, '«Atrás» vuelve a la página 1')
  assert.equal(at(), '/lista?q=toner')

  router.forward()
  await settle()
  assert.equal(page.value, 2, '«Adelante» también')

  // Salir a otra vista: la lista no toca la URL de destino aunque siga montada.
  await router.push('/otra?x=1')
  await settle()
  assert.equal(at(), '/otra?x=1')
  assert.equal(page.value, 2)
  scope.stop()

  // Sin clave en la URL, el paginador sólo avisa.
  let told = 0
  const plain = effectScope().run(() => usePagerHistory({ page: () => 1, queryKey: () => null, change: (value) => { told = value } }))!
  await plain.visit(4, undefined)
  assert.equal(told, 4)
  assert.equal(at(), '/otra?x=1')

  console.log('pager-history.test OK')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
