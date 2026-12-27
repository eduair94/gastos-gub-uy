/**
 * Las fichas enlazan a `/contracts` con un filtro. Esa vista es `noindex`.
 *
 * CUIDADO: sin `rel="nofollow"`, un crawler recorre cada artículo por cada organismo y cada
 * proveedor. Search Console, 27-12-2026: 319.525 páginas excluidas por `noindex`. La ficha de un
 * artículo tenía 25 enlaces de ese tipo y la de una compra hasta 30.
 *
 * El test lee las plantillas: ninguna ficha pierde el atributo sin aviso.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const APP = join(__dirname, '..', '..', 'app')
const FICHAS = [
  'pages/products/[code].vue',
  'pages/contracts/[id].vue',
  'pages/buyers/[id].vue',
  'pages/suppliers/[...id].vue',
  'components/CallBenchmarks.vue',
]

/** Un destino que siempre, o a veces, es el explorador con filtro. */
const FILTERED = /ContractsTo\(|comparablesLink\(|explorerLink|explorerTo\(|'\/contracts', query|\/contracts\?|supplierTo\(s\.name\)|contractSupplierTo\(/

let checked = 0
for (const file of FICHAS) {
  const source = readFileSync(join(APP, file), 'utf8')
  const template = source.slice(source.indexOf('\n<template>'))
  const links = [...template.matchAll(/<NuxtLink\b[\s\S]*?\n\s*>/g)].map(m => m[0])
  const filtered = links.filter(tag => FILTERED.test(tag.match(/:to="([^"]*)"/)?.[1] ?? ''))
  assert.ok(filtered.length > 0, `${file}: el test no encuentra ningún enlace con filtro`)
  for (const tag of filtered) {
    assert.match(tag, /rel=".*nofollow/, `${file}: falta nofollow en\n${tag}`)
    checked++
  }
}

console.log(`✓ ${checked} enlaces con filtro llevan nofollow en ${FICHAS.length} fichas`)
