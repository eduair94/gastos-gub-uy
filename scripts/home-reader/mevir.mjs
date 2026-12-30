#!/usr/bin/env node
/**
 * Lee la lista de llamados de MEVIR y la manda al sitio.
 *
 * Corre en un equipo de Uruguay, porque MEVIR no contesta fuera del país. No interpreta nada: el sitio
 * valida la lista y pide los archivos que le faltan. Sin dependencias.
 *
 * INSTALACIÓN: copiá este archivo y `token.txt` (la clave MEVIR_READER_TOKEN) a una carpeta del equipo.
 * Una tarea programada lo corre al minuto 10 de cada hora. `sync-open-calls` corre al 20.
 *
 * Run: node mevir.mjs
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SITE = process.env.GASTOS_SITE ?? 'https://conlatuya.checkleaked.cc'
const MEVIR = 'https://apps.mevir.org.uy'
const LIST = `${MEVIR}/sim/seam/resource/rest/llamados/obtenerLlamadosProveedores?orden=DESC&inicio=0&maximo=100`
const FILE = `${MEVIR}/mevir-upload-archivos/rest/llamado-laboral-proveedor/file/`
const USER_AGENT = 'Mozilla/5.0 (compatible; conlatuya-reader/1.0; +https://conlatuya.checkleaked.cc)'

const token = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'token.txt'), 'utf8').trim()

/** Dos intentos: el sitio de MEVIR corta alguna conexión. `null` si contesta que no existe. */
async function download(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': USER_AGENT }, signal: AbortSignal.timeout(60_000) })
      if (res.status === 404 || res.status === 410) return null
      if (!res.ok) throw new Error(`MEVIR contestó ${res.status}`)
      return Buffer.from(await res.arrayBuffer())
    }
    catch (error) {
      if (attempt === 2) throw error
      await new Promise(resolve => setTimeout(resolve, 5_000))
    }
  }
}

async function send(path, body, type, extra = {}) {
  const res = await fetch(`${SITE}/api/internal/mevir${path}`, {
    method: 'POST',
    headers: { 'content-type': type, 'x-reader-token': token, 'user-agent': USER_AGENT, ...extra },
    body,
    signal: AbortSignal.timeout(60_000),
  })
  if (!res.ok) throw new Error(`el sitio contestó ${res.status} a ${path || 'la lista'}`)
  return res.json()
}

const list = await download(LIST)
if (!list) throw new Error('MEVIR cambió la dirección de la lista')
const { data } = await send('', list, 'application/json')
let sent = 0
for (const uuid of data.wanted) {
  try {
    const file = await download(FILE + encodeURIComponent(uuid))
    await send(`/files/${uuid}`, file ?? '-', 'application/octet-stream', file ? {} : { 'x-file-missing': '1' })
    sent++
  }
  catch (error) {
    console.error(`${uuid}: ${error.message}`)
    process.exitCode = 1
  }
}
console.log(`${new Date().toISOString()} ${data.calls} llamados, ${sent} de ${data.wanted.length} archivos`)
