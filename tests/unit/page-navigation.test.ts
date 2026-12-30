/**
 * Lo que ve el lector entre que toca un enlace y lee la página nueva.
 *
 * El 30-12-2026, de la ficha de un proveedor a sus compras pasaban de 3,6 a 5,6 s con la página vieja en pantalla:
 * la nueva hacía sus pedidos en fila. Después aparecía por el pie y subía sola.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { START_LOCATION } from '../../app/node_modules/vue-router'
import options from '../../app/app/router.options'

const PAGES = join(__dirname, '../../app/pages')

// Las páginas del recorrido principal esperan sus pedidos una sola vez. La ficha de proveedor pide
// primero su dato, porque de él depende si la página existe.
const WAITS: Record<string, number> = { 'index.vue': 0, 'contracts/index.vue': 0, 'suppliers/index.vue': 0, 'suppliers/[...id].vue': 1 }
for (const [page, allowed] of Object.entries(WAITS)) {
  const source = readFileSync(join(PAGES, page), 'utf8')
  assert.equal(source.match(/= await use(Lazy)?Fetch/g)?.length ?? 0, allowed, `${page}: pedidos en fila`)
  assert.match(source, /await Promise\.all\(\[/, page)
}

const at = (path: string, hash = '') => ({ path, hash, fullPath: path + hash }) as any
const loadingEnd: Array<() => void> = []
let current = at('/contracts')
const nuxtApp: any = { hooks: { hookOnce: (name: string, fn: () => void) => { assert.equal(name, 'page:loading:end'); loadingEnd.push(fn) } } }
const root = { scrollHeight: 5000 }
const gestures = new EventTarget()
let resized: (() => void) | null = null
let landed: unknown = null
Object.assign(globalThis, {
  useNuxtApp: () => nuxtApp,
  useRouter: () => ({ currentRoute: { get value() { return current } } }),
  // Esperar un cuadro muestra la página nueva en el lugar equivocado.
  requestAnimationFrame: () => assert.fail('la subida no espera un cuadro'),
  window: Object.assign(gestures, { innerHeight: 800, scrollY: 200, scrollTo: (position: unknown) => { landed = position } }),
  ResizeObserver: class {
    constructor(private readonly changed: () => void) {}
    observe() { resized = this.changed }
    disconnect() { resized = null }
  },
  document: { documentElement: root, body: {}, getElementById: (id: string) => id === 'sello' ? { getBoundingClientRect: () => ({ top: 500 }) } : null },
  getComputedStyle: () => ({ scrollMarginTop: '80px', scrollPaddingTop: 'auto' }),
})
const go = (to: any, from: any, saved: any = null) => options.scrollBehavior.call({} as any, to, from, saved)

/** Termina la navegación y devuelve a dónde quedó la ventana. vue-router no tiene que moverla después. */
async function arrive(result: unknown): Promise<unknown> {
  assert.equal(await result, false)
  const position = landed
  landed = null
  return position
}

async function main() {
  const supplier = at('/suppliers/R1')
  const contracts = at('/contracts')
  const top = { left: 0, top: 0, behavior: 'instant' }

  // La página vieja sigue en pantalla: la ventana no se mueve hasta que se va.
  let leave!: () => void
  nuxtApp['~transitionPromise'] = new Promise<void>((resolve) => { leave = resolve })
  const pending = go(contracts, supplier)
  loadingEnd.pop()!()
  await new Promise(resolve => setTimeout(resolve, 5))
  assert.equal(landed, null)
  leave()
  assert.deepEqual(await arrive(pending), top, 'arriba de todo y sin animación')

  // Volver atrás devuelve al lugar guardado, también sin animación.
  delete nuxtApp['~transitionPromise']
  const saved = { left: 0, top: 900 }
  const back = go(contracts, supplier, saved)
  loadingEnd.pop()!()
  assert.deepEqual(await arrive(back), { ...saved, behavior: 'instant' })

  // La página abre con el esqueleto: espera a que la lista alcance el lugar guardado.
  root.scrollHeight = 1000
  const early = go(contracts, supplier, saved)
  loadingEnd.pop()!()
  assert.ok(resized)
  root.scrollHeight = 5000
  ;(resized as () => void)()
  assert.deepEqual(await arrive(early), { ...saved, behavior: 'instant' })
  assert.equal(resized, null, 'deja de mirar la altura')

  // Si el lector mueve la ventana mientras espera, nadie se la saca.
  root.scrollHeight = 1000
  const moved = go(contracts, supplier, saved)
  loadingEnd.pop()!()
  gestures.dispatchEvent(new Event('wheel'))
  assert.equal(await arrive(moved), null)
  assert.equal(resized, null)
  root.scrollHeight = 5000

  // `/contracts` corrige sus filtros al abrir: sigue siendo la misma página.
  const patched = go(contracts, supplier)
  current = { ...contracts, fullPath: '/contracts?supplierIds=R1' }
  loadingEnd.pop()!()
  assert.deepEqual(await arrive(patched), top)

  // Una navegación que perdió no mueve la ventana.
  const lost = go(contracts, supplier)
  current = at('/buyers')
  loadingEnd.pop()!()
  assert.equal(await arrive(lost), null)

  // A un ancla de otra página: debajo de la barra fija.
  current = at('/about', '#sello')
  const far = go(current, supplier)
  loadingEnd.pop()!()
  assert.deepEqual(await arrive(far), { left: 0, top: 620, behavior: 'instant' })

  // Dentro de la misma página: un filtro no mueve la ventana y un ancla usa la animación de la hoja.
  assert.equal(go({ ...contracts, fullPath: '/contracts?page=2' }, contracts), false)
  assert.deepEqual(go(at('/about', '#sello'), at('/about/')), { left: 0, top: 620 })
  assert.deepEqual(go(at('/about'), at('/about', '#sello')), { left: 0, top: 0 })
  // `#reportar-error` abre un diálogo: no hay un elemento con ese nombre.
  assert.equal(go(at('/about', '#reportar-error'), at('/about')), false)
  assert.equal(go(at('/about'), at('/about', '#reportar-error')), false, 'cerrar el diálogo tampoco')
  assert.deepEqual(go(at('/about'), at('/about', '#sello'), saved), saved)

  // Abrir la página: el navegador ya sabe dónde va.
  assert.equal(go(contracts, START_LOCATION), false)
  assert.deepEqual(go(contracts, START_LOCATION, saved), saved)
  assert.deepEqual(go(at('/about', '#sello'), START_LOCATION), { left: 0, top: 620 })

  console.log('page-navigation: OK')
}

main().catch((error) => { console.error(error); process.exit(1) })
