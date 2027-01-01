# Prensa y seguimientos: diseño

Fecha: 31 de diciembre de 2026. Estado: aprobado por el dueño el 31 de diciembre de 2026, sin ensayo.

## Objetivo

Una persona lee en Reddit que el Parlamento cambió una ley a favor de los importadores. Hoy no tiene dónde comprobarlo. Tiene que juntar el texto de la ley, la votación y la prensa por su cuenta.

El sitio va a ofrecer dos cosas:

1. **Prensa.** Una API que busca titulares en los diarios de Uruguay y en Presidencia.
2. **Seguimientos.** Una página por tema político, con su cronología y sus fuentes.

El primer seguimiento es la Ley de Competitividad y Reducción del Costo de Vida, por el [post que originó el pedido](https://www.reddit.com/r/uruguay/comments/1yyaogn/el_parlamento_uruguayo_y_su_incansable_lucha/).

## Lo que decidió el dueño

- Alcance: el archivo de titulares, la API, el MCP y los seguimientos.
- Publicación: automática, con verificador. Un tema se abre con 3 medios distintos y una fuente oficial.

Todo lo demás de este documento es propuesta.

## Lo que el sitio ya prometió

[agenda.ts](../../../app/data/agenda.ts) publica una política de reuso de prensa. Este diseño la cumple entera:

- De un medio se toma titular, medio, fecha y enlace.
- LaRed21 no se lee. Su `robots.txt` niega `/feed` a todo agente. Se comprobó otra vez el 31 de diciembre de 2026.
- Montevideo Portal permite el enlace y prohíbe el uso para IA. El Pueblo bloquea a los agentes de IA en su `robots.txt`.
- El sitio no resume titulares, porque sería inventar.

**De ahí sale la regla central: ningún titular de un medio llega a un modelo.** El código agrupa los titulares. El modelo lee sólo textos oficiales.

## Lo que no hace

- No guarda ni publica el texto de una nota. Guarda medio, título, fecha, sección y enlace.
- No usa la suscripción de El País. El MCP `elpais` sigue privado y sirve para investigar a mano.
- No resume notas ni titulares.
- No califica a un político ni a un partido. No dice «escándalo», «traición» ni «lobby».
- No sigue causas penales, muertes, salud ni vida privada de una persona.
- No reemplaza la búsqueda de prensa por organismo (`organism_news`).

**Sería un fracaso** atribuirle a un legislador un voto que no hizo, aunque el resto funcione.

## Alternativas

| Alternativa | A favor | En contra |
|---|---|---|
| Consultar Google News en cada búsqueda | No hay que guardar nada | Sin historia propia. El enlace pasa por Google. Un corte ajeno deja la API vacía |
| **Archivo propio desde los feeds de cada medio** | Historia propia, enlace directo, búsqueda rápida | Hay que cuidar cada lector |
| Leer las notas completas con un navegador | Permite resumir | Copia contenido ajeno, gasta la sesión del dueño y es frágil |

El dueño eligió el alcance que pide la segunda.

## Fuentes

Medición del 31 de diciembre de 2026, desde la PC del dueño, con el agente `gastos-gub/1.0 (+https://conlatuya.checkleaked.cc)`. Falta repetirla desde el servidor 167.

### Medios

| Medio | Dirección | Respuesta |
|---|---|---|
| El País | `elpais.com.uy/rss/informacion` | 200 |
| El Observador | `elobservador.com.uy/sitemap-news.xml` | 200 |
| la diaria | `ladiaria.com.uy/feeds/articulos/` | 200 |
| Montevideo Portal | `montevideo.com.uy/anxml.aspx?58` | 200 |
| Búsqueda | `busqueda.com.uy/sitemap-news.xml` | 200 |
| Brecha | `brecha.com.uy/feed/` | 200 |
| Caras y Caretas | `carasycaretas.com.uy/sitemap-news.xml` | 200 |
| Subrayado | `subrayado.com.uy/sitemap-news.xml` | 200 |
| Telenoche | `telenoche.com.uy/sitemap-news.xml` | 200 |
| Telemundo | `teledoce.com/feed/` | 200 |
| El Telégrafo | `eltelegrafo.com/feed/` | 200 |
| El Pueblo | `elpueblodigital.uy/feed/` | 200 |
| En Perspectiva | `enperspectiva.uy/feed/` | 200 |

El `robots.txt` de los 13 permite estas direcciones a nuestro agente. Volumen, medido sin En Perspectiva: unas 460 notas en 48 horas. Unas 34 tienen una palabra política en el titular. La medición cae en fin de año, así que es un piso.

El feed `/rss/informacion/politica` de El País contestó 403 al agente propio. `/rss/informacion` trae la sección en cada nota y alcanza.

### Fuentes oficiales

| Fuente | Qué da | Respuesta |
|---|---|---|
| Presidencia, `/comunicacion/noticias` | Título, fecha, bajada y enlace, en HTML | 200 |
| Presidencia, `/institucional/normativa` | Leyes y decretos promulgados | 200 |
| Diputados, `DApedidosInformes.json` | Pedidos de informes: organismo, autor, tema, estado y PDF (2.872 filas) | 200 |
| Diputados, `DAdiarioSesiones.json` | Diario de cada sesión, en PDF (684 filas) | 200 |
| IMPO, `/bases/leyes/{número}-{año}?json=true` | Texto de la ley por artículo | 200 |
| `parl_sessions` | Votaciones con recuento y minuto del video | Ya está en la base |

**`parlamento.gub.uy` queda afuera.** Contesta 403 al agente propio, también en sus datos abiertos. Sólo contestó 200 a un pedido con agente de navegador.

La regla del repo está en [comprasestatales-reader.ts](../../../src/jobs/lib/comprasestatales-reader.ts): un rechazo sostenido es una decisión del sitio. El trabajo no se disfraza de navegador. La página enlaza la ficha del asunto (173622 para esta ley) para que la abra el lector. El dueño puede pedirle acceso al Parlamento, y esa fuente se suma después.

## Partes

### 1. Archivo de titulares

- `shared/press/outlets.ts`: tabla de medios con id, nombre, dirección, formato, tipo y grupo editorial. Los tipos son los de [news-source-type.ts](../../../shared/news-source-type.ts): prensa, oficial o partidaria.
- `shared/press/parse.ts`: lectores puros para RSS, sitemap de noticias y el HTML de Presidencia. Reusa el lector de entidades de [news-search.ts](../../../shared/news-search.ts), que pasa a un módulo común.
- `press_items`: `outletId`, `sourceType`, `title`, `url` canónica, `section`, `publishedAt`, `firstSeenAt` y `political`. La clave única es `url`.
- `press_outlets`: última lectura buena, último error y cantidad de notas. Sin esto, un feed caído parece un día sin noticias.
- `src/jobs/press/refresh-press.ts`: cada 30 minutos. Lee en paralelo, con un pedido por medio. Escribe sólo las notas nuevas.
- Un medio sin lectura buena en 24 horas hace fallar la corrida. `job-alert` avisa a Sentry.

`firstSeenAt` es la hora en que el sitio vio la nota. Permite responder «qué apareció desde ayer», que `organism_news` no puede contestar.

### 2. API y MCP

| Dirección | Qué devuelve |
|---|---|
| `GET /api/prensa` | Titulares. Filtros: `q`, `medio`, `tipo`, `politica`, `desde`, `hasta`, `page`, `limit` (60 como máximo) |
| `GET /api/prensa/medios` | Cada medio, su última lectura y su cantidad de notas |
| `GET /api/v1/prensa/changes` | Notas nuevas desde un cursor. Usa [changes-feed.ts](../../../app/server/utils/changes-feed.ts) |
| `GET /api/seguimientos` | Lista de seguimientos publicados |
| `GET /api/seguimientos/{slug}` | Un seguimiento con su cronología |

- La lectura es pública, con los límites que ya tiene la API.
- Las cinco direcciones entran en el OpenAPI. El asistente y `call_endpoint` las toman de ahí.
- El MCP suma `search_press` y el tipo `trackings` de `list_publications` y `get_publication`.
- Montevideo Portal y El Pueblo piden en su `robots.txt` que la IA no use su contenido. El MCP y el asistente agregan `para=ia` a cada lectura, y la API saca las notas de esos dos medios. El sitio y la API pública las muestran con su enlace.
- Cada respuesta de prensa lleva el aviso: «Titulares de terceros. El sitio no verificó su contenido.»

### 3. Seguimientos

Colección `trackings`. Un seguimiento tiene:

- `slug`, título, bajada y pregunta que responde, en español e inglés.
- `status`: `propuesto`, `publicado`, `cerrado` o `retirado`.
- `origin`: `curado` o `automatico`.
- `events`: la cronología. Cada hecho tiene fecha, tipo, texto y fuente.
- `matchTerms`: las palabras que atan una nota nueva al tema. En un tema automático las elige el código, desde el texto oficial. En uno curado vienen en el archivo del tema.
- `unknowns`: lo que todavía no se sabe.
- `corrections`: cada corrección, con su fecha.
- `rejectedReasons`: por qué el verificador lo frenó.
- `answer`: la respuesta del modelo sin tocar. No sale en la API.

Los tipos de hecho y su origen:

| Tipo | De dónde sale | Quién lo escribe |
|---|---|---|
| `prensa` | `press_items` | Titular textual y enlace |
| `presidencia` | `press_items` oficiales | Titular textual y enlace |
| `votacion` | `parl_sessions` | Recuento, resultado y minuto, con el aviso de `/parlamento`: lo escuchó una máquina |
| `norma` | PDF de Presidencia o IMPO | Cita textual del artículo |
| `pedido-informes` | Diputados | Autor, organismo, tema y estado, por código |
| `nota-editorial` | Las notas que enlaza | Un asistente de IA a pedido. Un diff lo revisa. Sólo en los curados |

**El modelo no redacta nada.** En un tema automático, el código copia los textos de la fuente oficial. La cronología también son textos literales.

Una nota nueva entra sola a un seguimiento publicado cuando cumple tres condiciones: comparte al menos dos `matchTerms`, uno de ellos poco frecuente en el archivo, y pasa el filtro de temas excluidos. No usa el modelo. Un seguimiento sin hechos nuevos en 60 días pasa a `cerrado`. Sigue en línea y se reabre si aparece una nota.

### 4. Apertura automática

**El tema nace de un hecho oficial, no de un titular.** `src/jobs/press/open-trackings.ts` corre dos veces por día:

1. Toma los hechos oficiales de los últimos 7 días: noticias de Presidencia y normas promulgadas. Un pedido de informes es lo que sospecha un legislador: se suma a un tema abierto y no abre uno.
2. El código saca de cada uno sus palabras distintivas, que son las poco frecuentes en el archivo. Un trámite, un lugar, un mes o quien gobierna no cuentan: «gobierno» y «Salto» unen notas que no tienen nada que ver.
3. El código junta las notas que comparten esas palabras. Exige 3 grupos editoriales distintos. Dos medios de un mismo dueño cuentan como uno. Telenoche, Subrayado y Montevideo Portal también cuentan como uno, porque su dueño no se confirmó.
4. El código descarta los temas excluidos por sección y por lista de palabras: penal, muerte, salud y vida privada. La lista sobra a propósito. Si un solo medio cuenta el tema como una causa penal o una muerte, el tema no se abre.
5. El código descarta el hecho que ya tiene tema. Alcanza con dos palabras en común, una de ellas rara, o con una nota en común. Contra un tema retirado alcanza una palabra rara: otro documento no lo reabre.
6. Si el hecho es una noticia de Presidencia, el modelo lee **sólo esa noticia** y contesta con números: qué oraciones se copian y qué preguntas quedan abiertas.
7. El código arma los textos y decide. Lo rechazado queda guardado con sus motivos.

Una votación no alcanza como hecho oficial para abrir un tema. El recuento sale de subtítulos automáticos y el asunto lo escribe un modelo. Se suma a la cronología sólo cuando comparte el número de ley o tres palabras distintivas. Nunca se ata por cercanía de fecha.

Una controversia sin ningún hecho oficial no abre un tema sola. Es el costo de la fuente oficial obligatoria. Esos temas entran por pedido, como curados.

Topes: 2 aperturas y 6 llamadas al modelo por día. El orden es el que fija [rotator.ts](../../../shared/ai/rotator.ts): Claude, Gemini y Groq. Cada respuesta del modelo se guarda antes de usarla.

#### Riesgo aceptado (01-01-2027)

Tres rondas de revisión independiente encontraron temas sensibles que pasaban. La apertura quedó apagada un día. El dueño pidió los arreglos y eligió encenderla sin aprobar cada tema. Lo que cambió:

1. La lista de temas excluidos suma las formas que faltaban de muerte, causa judicial, violencia, salud y familia. Cada una tiene su prueba.
2. Un nombre propio nunca es una palabra del tema. Los titulares dicen cuál palabra es un nombre: los medios escriben el resto en minúscula. Un cargo tampoco lo es.
3. Dos palabras son la misma sólo en singular, plural o femenino. «Redes» ya no coincide con «reducción», ni «salud» con «saludó».
4. Un tema retirado frena otro que comparte una palabra de su título o del tema, o dos de sus hechos. Un documento rechazado por un tema excluido frena igual durante un mes.
5. Una sola nota excluida que comparte una palabra rara del tema alcanza para frenarlo.
6. El documento de Presidencia se revisa entero antes de pagar la llamada.

Con las 799 notas que el archivo tenía el 01-01-2027, la regla abre un solo tema: el precio de los combustibles, con seis notas correctas.

**Lo que queda.** Ninguna lista de palabras ve un eufemismo. Una noticia sobre una muerte que no usa ninguna palabra de la lista puede abrir un tema. El dueño recibe un correo en cada apertura, con la forma de retirarlo.

### 5. Los textos de un tema automático

La primera versión dejaba que el modelo escribiera la bajada y un verificador la revisaba. La revisión independiente encontró textos falsos que pasaban todas las reglas. «Los precios aumentan» usa sólo palabras de un documento que dice que no aumentan. Por eso cambió el método: `shared/press/verify-tracking.ts` copia, y el modelo sólo elige.

| Fuente | Título | Bajada | Modelo |
|---|---|---|---|
| Noticia de Presidencia | El de la noticia | De una a tres oraciones, entre comillas | Elige los números |
| Norma | El de la norma | Fecha y aviso del texto completo | No |

- Una norma no se cita. Su PDF es un escaneo y el lector cambia letras.
- Una oración se copia entera. Una abreviatura, una sigla o una inicial no la cortan: media oración puede decir lo contrario.
- Lo que falta saber sale de una lista fija de preguntas. El código descarta la pregunta cuando el documento entero trae palabras que la contestan.
- El documento entero decide si el tema está excluido, no sólo las oraciones elegidas.
- Una fuente que no contesta 200 no abre un tema. El enlace a `parlamento.gub.uy` es una referencia para el lector y no respalda ningún hecho.

En un curado, el voto por partido se publica con su fuente al lado.

### 6. Páginas

- `/seguimientos`: lista, con el último hecho y la cantidad de medios de cada tema.
- `/seguimientos/[slug]`: la pregunta, la respuesta corta, la cronología, lo que falta saber y las fuentes.
- `/parlamento` y `/analytics/agenda` enlazan a la lista. La agenda conserva su política de reuso. Sólo cambia la frase que dice que no se puede saber qué nota es nueva.

```
┌───────────────────────────────────────────────────────────────┐
│ SEGUIMIENTO · Ley de competitividad                           │
│ ¿Quién puede importar un producto que ya tiene importador?    │
│ La ley creó un registro simplificado. Los productos ya        │
│ registrados quedaron afuera.                                  │
├──────────────────────────────────────┬────────────────────────┤
│ CRONOLOGÍA                           │ QUÉ DICE LA LEY        │
│ 24 dic  Norma · promulgada           │ Art. 118, cita textual │
│ dic     Votación · Diputados, 1:02:33│ QUÉ NO SE SABE         │
│ dic     Prensa · la diaria           │ · Qué productos define │
│ dic     Prensa · El Observador       │   la reglamentación    │
│ [ver los hechos anteriores]          │ [Reportar un error]    │
└──────────────────────────────────────┴────────────────────────┘
```

En el teléfono, la columna derecha pasa arriba de la cronología. Cada página automática avisa arriba que la armó un programa. Reusa `CollapsePanel`, `StatusChip`, `InvSources`, `DataPager` y `FeedbackDialog`, que recibe el reporte de errores. Antes de escribir una cronología propia se mira `VTimeline`.

## El primer seguimiento

Es curado y se guarda en el repo. Lo que ya está comprobado en el [PDF promulgado](https://medios.presidencia.gub.uy/legal/2026/leyes/12/cons_min_462.pdf):

- La promulgación es del 24 de diciembre de 2026. La sanción del Senado es del 15 de diciembre.
- El registro simplificado está en el **artículo 118**. El post dice 139. En la ley, el 139 trata del Banco Central.
- El artículo 118 excluye «el conjunto de productos ya registrados con antelación a esta ley».
- El artículo 119 cambia las reglas de competencia en las compras públicas. Es el vínculo con el resto del sitio.

Lo que hay que comprobar en su fuente antes de publicar:

- El texto original del Ejecutivo y el del Senado, para mostrar qué cambió.
- El recuento de Diputados. La prensa habla de 96 votos en general.
- El voto por partido del artículo del segundo importador. El Observador y la diaria lo cuentan, y un resumen de buscador no alcanza.
- La crítica atribuida a Bonilla en el post. Sin fuente, no se publica.

## Etapas

Cada etapa sale en su propio cambio y sirve sola.

1. Archivo, API y MCP.
2. Seguimientos y la ley de competitividad.
3. Apertura automática. Encendida el 01-01-2027: ver «Riesgo aceptado».

Al abrir un seguimiento automático, el dueño recibe un correo con el enlace. El flujo «Retirar un seguimiento» de Actions lo saca de línea y deja escrito el motivo. No depende del deploy.

## Comprobaciones

- Test puro de cada lector con un feed real guardado.
- Test puro de los textos: la bajada es una copia, y una respuesta del modelo con otra forma no publica nada.
- Test que falla si un titular de un medio entra en el pedido al modelo.
- `openapi-coverage.test.ts` cubre las direcciones nuevas.
- Índices en `scripts/ensure-indexes.ts`: `url` único, `publishedAt`, `political` con `publishedAt`, texto en `title`, y `slug` único.
- Tiempo de `/api/prensa` medido con 100.000 filas, que equivale a más de un año al ritmo actual (unas 230 notas por día).
- `npm run check:layout`, y las dos páginas a 1280 y 360 píxeles.
- Después del deploy: las direcciones nuevas y las páginas en vivo.

## Queda a criterio de quien construye

- El nombre de los campos internos y el reparto en archivos.
- La lista exacta de palabras políticas, siempre que se mida contra los feeds guardados.
- El aspecto de la cronología, dentro de [DESIGN.md](../../../app/DESIGN.md). El dorado sigue reservado para el dinero.
