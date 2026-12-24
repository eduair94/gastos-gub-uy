/**
 * Los métodos de Array que usan Vue y Vuetify y que un navegador viejo no trae.
 *
 * Vuetify 4 llama a `toSorted` al arrancar. Chrome 109 (el último en Windows 7 y 8),
 * Safari 15 y Firefox 114 no lo tienen: la app se cortaba y la página quedaba en blanco,
 * aunque el servidor la hubiera mandado entera (Sentry GASTOS-GUB-H, 24-12-2026).
 *
 * El build traduce la sintaxis, no agrega métodos. Este archivo agrega sólo los que faltan.
 * Lo instala plugins/array-polyfills.client.ts antes que cualquier otro plugin.
 */

type AnyArray = ArrayLike<unknown>

/** `slice` da una copia sin tocar el original, también para algo parecido a un array. */
const copy = (list: AnyArray): unknown[] => Array.from(list)

function findLastIndex(this: AnyArray, test: (value: unknown, index: number, list: AnyArray) => unknown, self?: unknown): number {
  for (let index = this.length - 1; index >= 0; index -= 1) {
    if (test.call(self, this[index], index, this)) return index
  }
  return -1
}

const METHODS: Record<string, (this: AnyArray, ...args: never[]) => unknown> = {
  toSorted(this: AnyArray, compare?: (a: unknown, b: unknown) => number) {
    return copy(this).sort(compare)
  },
  toReversed(this: AnyArray) {
    return copy(this).reverse()
  },
  toSpliced(this: AnyArray, ...args: unknown[]) {
    const list = copy(this)
    list.splice(...(args as [number, number, ...unknown[]]))
    return list
  },
  with(this: AnyArray, position: number, value: unknown) {
    const list = copy(this)
    const offset = Math.trunc(Number(position)) || 0
    const index = offset < 0 ? list.length + offset : offset
    if (index < 0 || index >= list.length) throw new RangeError(`Invalid index : ${position}`)
    list[index] = value
    return list
  },
  findLastIndex,
  findLast(this: AnyArray, test: (value: unknown, index: number, list: AnyArray) => unknown, self?: unknown) {
    const index = findLastIndex.call(this, test, self)
    return index === -1 ? undefined : this[index]
  },
}

/** Agrega a `proto` los métodos que le faltan. Devuelve los nombres que agregó. */
export function installArrayPolyfills(proto: object = Array.prototype): string[] {
  const missing = Object.keys(METHODS).filter(name => !(name in proto))
  for (const name of missing) {
    // No enumerable, como los nativos: un `for...in` sobre un array no los ve.
    Object.defineProperty(proto, name, { value: METHODS[name], writable: true, configurable: true, enumerable: false })
  }
  return missing
}
