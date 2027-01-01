#!/usr/bin/env node
/**
 * Escribe en el `.env` del servidor las credenciales de los aportes. Lo corre el deploy.
 *
 * Cada valor viene del secreto del mismo nombre. Los secretos mandan: borrar uno borra la credencial del
 * servidor, y ese medio de pago vuelve a su enlace externo.
 * TRAMPA: el log del deploy es público. Nunca imprimas un valor.
 */
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { read, rewrite, save } from './lib/env-file.mjs'

const NAMES = ['MERCADOPAGO_ACCESS_TOKEN', 'PAYPAL_CLIENT_ID', 'PAYPAL_CLIENT_SECRET']

export function syncDonationsEnv(source, text) {
  const values = Object.fromEntries(NAMES.map(name => [name, source[name]?.trim()]).filter(([, value]) => value))
  for (const [name, value] of Object.entries(values)) {
    if (/\s/.test(value)) throw new Error(`${name}: tiene espacios o saltos de línea`)
  }
  return rewrite(text, NAMES, values)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = join(dirname(dirname(fileURLToPath(import.meta.url))), '.env')
  const before = read(file)
  const after = syncDonationsEnv(process.env, before)
  if (after !== before) save(file, after)
  for (const name of NAMES) console.log(`[donations] ${name}: ${process.env[name]?.trim() ? 'escrita' : 'sin secreto'}`)
}
