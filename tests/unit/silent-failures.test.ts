/**
 * Una acción del lector que falla tiene que decirlo.
 *
 * «Marcar todo como leído» ponía el contador en cero y descartaba el error: al recargar, volvía todo
 * sin leer. Este test busca el error descartado en el código del navegador. Cada caso permitido
 * lleva su motivo.
 *
 * Corré con: npx tsx tests/unit/silent-failures.test.ts
 */
import { strict as assert } from 'node:assert'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const APP = join(__dirname, '..', '..', 'app')
const ROOTS = ['pages', 'components', 'composables', 'layouts', 'plugins']

/** Archivo → cuántos errores puede descartar, y por qué. */
const ALLOWED: Record<string, { count: number, why: string }> = {
  'components/NotificationBell.vue': { count: 1, why: 'marcar una como leída mientras se abre el llamado' },
  'pages/app/notificaciones.vue': { count: 1, why: 'marcar una como leída mientras se abre el llamado' },
  'composables/useAssistant.ts': { count: 3, why: 'la copia en la cuenta va por detrás: la charla ya está en el navegador, y la sincronización se repite al volver a la pestaña' },
  'composables/useAuth.ts': { count: 2, why: 'el aviso de cuenta sin confirmar ofrece reenviar el correo; y una cuenta ya borrada que Firebase recuerda se cierra en la próxima carga, cuando `resume` recibe un 401' },
  'plugins/firebase.client.ts': { count: 1, why: 'sin almacenamiento la sesión dura la visita' },
}

function files(dir: string): string[] {
  return readdirSync(join(APP, dir), { withFileTypes: true }).flatMap((e) => {
    const path = `${dir}/${e.name}`
    if (e.isDirectory()) return files(path)
    return /\.(?:vue|ts)$/.test(e.name) ? [path] : []
  })
}

const found: Record<string, number> = {}
for (const file of ROOTS.flatMap(files)) {
  const n = readFileSync(join(APP, file), 'utf8').match(/\.catch\(\(\w*\) => (?:\{\s*\}|undefined)\)/g)?.length ?? 0
  if (n) found[file] = n
}

for (const [file, n] of Object.entries(found)) {
  assert.ok(n <= (ALLOWED[file]?.count ?? 0), `${file} descarta ${n} errores. Mostrá la falla, o anotá el motivo en ALLOWED.`)
}
for (const file of Object.keys(ALLOWED)) assert.ok(found[file], `${file} ya no descarta errores: sacalo de ALLOWED.`)

// Un corte de red al abrir una ficha termina en la página de error: tiene que poder reintentar ahí mismo.
const errorPage = readFileSync(join(APP, 'error.vue'), 'utf8')
assert.match(errorPage, /@click="reload"/)
assert.match(errorPage, /errorPage\.leadOffline/)

console.log(`ok · ${Object.keys(found).length} archivos descartan un error, todos con motivo`)
