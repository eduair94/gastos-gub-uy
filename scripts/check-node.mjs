#!/usr/bin/env node
// Corta el build en un Node que Nuxt 4 no soporta. Corre en el `prebuild` de app/.
// El script de deploy elige su propio Node: esto es la segunda barrera.
import { supportsNuxt } from './node-support.mjs'

if (!supportsNuxt(process.versions.node)) {
  console.error(`\n[check-node] Nuxt 4 no soporta Node ${process.versions.node}.`)
  console.error('[check-node] Usá Node 22.22.3 o posterior de la rama 22, 24.15 o posterior de la rama 24, o 26 (ver app/.nvmrc).')
  process.exit(1)
}
