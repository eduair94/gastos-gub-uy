# Prensa y seguimientos: plan de implementación

> **Para quien ejecute:** usar superpowers:executing-plans, tarea por tarea. El dueño aprobó el diseño y la construcción de las tres etapas el 31 de diciembre de 2026.

**Objetivo:** archivo de titulares uruguayos con API y MCP, y páginas de seguimiento de temas políticos con cronología y fuentes.

**Arquitectura:** los lectores puros viven en `shared/press`. Los trabajos de `src/jobs/press` escriben en Mongo. Nitro sirve la lectura. El modelo sólo recibe textos oficiales.

**Spec:** [2026-12-31-seguimientos-prensa-design.md](../specs/2026-12-31-seguimientos-prensa-design.md)

## Reglas para todas las tareas

- Ningún titular de un medio entra en un pedido a un modelo.
- De una nota se guarda medio, título, fecha, sección y enlace.
- El agente es `SITE_USER_AGENT`. LaRed21 y `parlamento.gub.uy` no se leen.
- Topes: 2 aperturas y 6 llamadas al modelo por día. `limit` de la API: 60.
- Un modelo de Mongoose lleva la guarda `mongoose.models.X ||` y `{ collection }`. El índice va en `ensure-indexes.ts`.
- Los tests son programas `tsx` en `tests/unit`.

## Casos que el diseño no nombra y se prueban

1. Un feed contesta 200 con HTML o vacío: cuenta como lectura fallida (tarea 1 y 2).
2. Una nota cambia de título o repite la dirección con `utm_`: queda una fila (tarea 1).
3. Una fecha futura o de 2017 en un feed: no encabeza la lista (tarea 1).
4. `q` con acentos, comillas o caracteres de expresión regular (tarea 3).
5. Un tema retirado no se vuelve a abrir en la corrida siguiente (tarea 6).

## Tareas

### 1. Lectores de prensa

Crea `shared/press/outlets.ts`, `shared/press/parse.ts`, `shared/press/political.ts` y `tests/unit/test-press-parse.ts`. Los feeds de prueba van recortados en `tests/fixtures/press/`.

Produce:
- `OUTLETS: readonly Outlet[]`, con `{ id, name, url, format: 'rss' | 'news-sitemap' | 'presidencia', type: NewsSourceType, group: string }`
- `parseFeed(body: string, outlet: Outlet, now: Date): PressNote[]`, con `{ url, title, section, publishedAt }`
- `canonicalUrl(raw: string): string | null`
- `isPolitical(note: { title: string, section: string | null }): boolean`
- `isExcluded(note): boolean`, para penal, muerte, salud y vida privada

- [x] Test con cada formato, dirección con `utm_`, HTML en lugar de feed, fecha imposible y sección
- [x] Implementar y commit

### 2. Archivo

Crea `shared/models/press_item.ts`, `shared/models/press_outlet.ts`, `src/jobs/press/refresh-press.ts` y `tests/unit/test-press-refresh.ts`. Modifica `ensure-indexes.ts`, `cronserver.ts`, `models/index.ts` y `package.json`.

Produce: `planWrites(notes, known: Set<string>, now)` puro, y `staleOutlets(rows, now): string[]` con 24 horas.

- [x] Test de `planWrites` (sólo filas nuevas) y `staleOutlets`
- [x] Implementar, correr con `--dry-run` contra los feeds reales y commit

### 3. API y MCP

Crea `app/server/api/prensa/index.get.ts`, `app/server/api/prensa/medios.get.ts` y `app/server/api/v1/prensa/changes.get.ts`. Modifica `openapi-reads.ts`, `nuxt.config.ts` (caché de 5 minutos) y `packages/mcp/src/tools.ts` (`search_press`).

- [x] Test del filtro que arma la consulta, con `q` hostil
- [x] `openapi-coverage.test.ts` en verde
- [x] Medir con 100.000 filas y anotar los segundos en el PR
- [x] **Sale la etapa 1** (01-01-2027)

### 4. Seguimientos

Crea `shared/types/tracking.ts`, `shared/models/tracking.ts`, `shared/press/match.ts`, `shared/press/seed/ley-competitividad.ts`, `src/jobs/press/update-trackings.ts` y sus tests.

Produce:
- `distinctiveTerms(text: string, frequency: (term: string) => number, max?: number): string[]`
- `noteMatches(note, matchTerms: { term: string, rare: boolean }[]): boolean`: dos términos, uno de ellos raro, y sin exclusión
- `mergeEvents(current, incoming): TrackingEvent[]`: sin repetir por fuente

- [x] Test de coincidencia, de exclusión y de unión sin repetidos
- [x] Comprobar en su fuente cada dato de la ley y escribir el curado
- [x] Implementar y commit

### 5. Páginas

Crea `app/pages/seguimientos/index.vue`, `app/pages/seguimientos/[slug].vue`, `app/server/api/seguimientos/index.get.ts`, `app/server/api/seguimientos/[slug].get.ts` y el sitemap. Modifica `nav.ts`, los locales, `agenda.ts`, `llms.txt.get.ts`, `/parlamento` y `packages/mcp/src/reports.ts`.

El MCP suma el tipo `trackings` a `PUBLICATIONS`. Reemplaza a `list_trackings` y `get_tracking`: `list_publications` y `get_publication` ya hacen eso.

- [x] Un fallo de Mongo da 503, y un `slug` que no existe da 404
- [x] `check:layout`, 1280 y 360 píxeles
- [x] **Sale la etapa 2** (01-01-2027)

### 6. Apertura automática

Crea `shared/press/verify-tracking.ts`, `src/jobs/press/open-trackings.ts`, `scripts/withdraw-tracking.ts` y sus tests.

Produce: `buildTexts(official, answer): { texts: AutoTexts | null, reasons: string[] }` y `modelInput(official): string`. El modelo elige oraciones y no redacta: ver la sección 5 del diseño.

- [x] Test: la bajada es una copia literal, y una respuesta con otra forma no publica nada
- [x] Test: `modelInput` no contiene ningún titular de tipo `prensa`
- [x] Test: un tema retirado no se reabre
- [x] Correo al dueño en cada apertura
- [x] **Sale la etapa 3**, con los arreglos de «Riesgo aceptado»

### 7. Cierre

- [x] `context.md` de `src/jobs`, `shared` y `app/server`
- [x] Mirar en vivo la API, las dos páginas y la primera corrida
- [x] Borrador del pedido de acceso al Parlamento, sin enviar
