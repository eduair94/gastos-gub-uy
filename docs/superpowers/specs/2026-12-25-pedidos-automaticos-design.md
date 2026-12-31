# Pedidos automáticos de información por anomalías

Fecha: 2026-12-25. Estado: aprobado por el dueño el 25-12-2026. Los filtros, los topes, la prueba de ASSE y «publicar los documentos» cambiaron el 30-12-2026: ver [pedidos por todas las anomalías](2026-12-30-pedidos-todas-las-anomalias-design.md). Issue: [#30](https://github.com/eduair94/gastos-gub-uy/issues/30).

## Qué se pide

El sitio detecta una anomalía sin explicación. El sistema pide los documentos de esa compra al organismo.
El pedido sale solo, con la firma del dueño, al amparo de la Ley 18.381.

El dueño decidió tres cosas:

1. Firma él.
2. El envío es automático. No aprueba cada pedido.
3. Se usan los tres canales: correo, quesabes.uy y SAIP.

## Objetivos

- Conseguir los documentos que explican o confirman un precio anómalo.
- Mostrar en la ficha si el organismo respondió.
- Cuidar la credibilidad de quien firma.

## Fuera de alcance

- Pedidos por anomalías de otro tipo que `price_spike`.
- Pedidos en nombre de los lectores. Siguen con el panel actual de la ficha.
- Recursos judiciales por falta de respuesta.
- Publicar los documentos recibidos. Pueden traer datos personales. El dueño los carga a mano.

## Lo que no puede pasar

- Un mismo caso llega dos veces a un organismo.
- Un pedido acusa a alguien o afirma un delito.
- La cédula o el domicilio aparecen en el sitio, en el repo, en un log o en quesabes.uy.
- Un organismo recibe una avalancha de pedidos.

## Límites

- El artículo 13 de la ley pide identificación, domicilio y contacto. La guía de la UAIP agrega la cédula.
- El artículo 14 no obliga a crear información ni a hacer análisis. El pedido solicita documentos existentes, nunca una explicación.
- El artículo 15 da 20 días hábiles, prorrogables por otros 20.
- El repo es público.
- El SAIP exige una sesión de gub.uy. El sistema no escribe contraseñas ni inicia sesiones.
- El SAIP publica las solicitudes respondidas. quesabes.uy publica para siempre el nombre y todo el texto.
- quesabes.uy no documenta una API de envío. Su `robots.txt` excluye `/new/` para bots. Sí documenta el enlace con el texto cargado.

## Medición del 25-12-2026

La API pública devuelve 58 anomalías «sin explicación». Pasan el filtro 16: 9 de ASSE, 1 del Ministerio del Interior y 6 de otros organismos.

## Alternativas

| Alternativa | A favor | En contra |
|---|---|---|
| Sólo correo | Es vía oficial y se automatiza entera | Hay que verificar cada dirección |
| Sólo quesabes.uy | Pedido y respuesta públicos | ASSE ya derivó pedidos de ahí a su portal |
| Sólo SAIP | Es el sistema formal del Estado | Exige sesión de gub.uy y no cubre a todos |
| **Los tres, uno por pedido** | Cada organismo recibe el pedido por la vía que atiende | Son tres adaptadores |

El asistente recomendó sólo correo. **El dueño eligió los tres.** Se leen como un canal por pedido, no como tres copias del mismo pedido: tres copias abren tres expedientes por el mismo caso.

## Cómo funciona

```
04:15 detector y triage ─► 09:00 selección ─► aviso al dueño ─► 24 h ─► envío por el canal del organismo
                                                    │                          │
                                                 cancelar              20 días hábiles ─► aviso de vencimiento
```

### 1. Selección

Un job nuevo, `src/jobs/info-requests.ts`, selecciona todos los días a las 09:00 de Uruguay. El mismo job envía cada hora de un día hábil, de 09:00 a 17:00, los pedidos que ya cumplieron las 24 horas. Una anomalía entra si cumple todo:

- Cumple `UNEXPLAINED_PRICE` ([unexplained.ts](../../../shared/utils/unexplained.ts)) y su veredicto corresponde al `dataVersion` actual.
- El precio es al menos 2 veces el techo habitual (`expectedRange.max`).
- El exceso, (precio − techo) × cantidad, llega a $ 20.000. Otra moneda se convierte con los helpers existentes.
- Su veredicto tiene 48 horas o más.
- La compra tiene número oficial y nunca entró en un pedido, tampoco en uno cancelado.
- El organismo tiene un canal verificado.

El job agrupa los casos por autoridad. Los hospitales van juntos en un pedido a ASSE. La autoridad tiene clave propia. `infoRequestAuthority` no sirve como clave: devuelve `null` si el organismo no tiene página en quesabes.uy.

Topes: 5 compras por pedido, 1 pedido por autoridad cada 30 días, 3 pedidos por semana en total. Entra primero el mayor exceso. Lo que no entra espera a la corrida siguiente. Un pedido cuenta para los topes desde el aviso. Uno cancelado o rebotado deja de contar.

### 2. Texto

El texto sale de una plantilla fija en [shared/info-request.ts](../../../shared/info-request.ts), que se amplía para aceptar varias compras. La IA no redacta nada. La lista de documentos de estos pedidos es propia: el panel de los lectores conserva sus seis casillas.

Por cada compra: número, objeto, artículo, precio unitario publicado, adjudicatario y ficha oficial. Se piden estos documentos:

1. La resolución de adjudicación y los informes que la fundamentan.
2. Las ofertas y el cuadro comparativo.
3. Las facturas y las órdenes de pago.
4. Las actas de recepción o los remitos.
5. Si el precio publicado tiene un error de carga, el documento que lo corrige.

El texto no dice «anomalía», «sobreprecio» ni «irregularidad».

Los datos de identidad se agregan al enviar. No se guardan en la base ni en el aviso. El correo lleva nombre, cédula, domicilio y contacto. quesabes.uy recibe sólo el texto: el nombre lo pone la cuenta. El SAIP toma la identidad de la sesión.

### 3. Aviso y freno

El dueño recibe un correo con el texto, el organismo, el canal y la hora de salida. Un enlace firmado abre una página con el botón «Cancelar». La página cancela con `POST`, porque los filtros de correo abren los enlaces `GET`.

Sin cancelación, el pedido sale en la primera corrida horaria posterior a las 24 horas. El aviso dice esa hora. Si el correo de aviso falla, el pedido no sale. Antes de enviar, el job aplica otra vez todo el filtro de selección. El detector borra las anomalías que ya no se reproducen. Una compra que no pasa sale del pedido. Un pedido sin compras se cancela.

Si la dirección del organismo cambió después del aviso, el pedido recibe otro aviso y otras 24 horas. Si el organismo perdió su canal, el pedido se cancela. Un aviso que no llegó se repite en cada corrida.

### 4. Canales

Un registro en `shared/` guarda por autoridad: canal, dirección, página oficial que la publica y fecha de verificación. Verificar es parte del trabajo: la etapa 1 verifica las autoridades de todos los casos que hoy pasan el filtro. Sin fila no hay envío. El orden de preferencia es:

1. **SAIP**, si el organismo recibe solicitudes ahí. El Ministerio del Interior y el MEC figuran hoy.
2. **Correo**, si el organismo publica una dirección de transparencia.
3. **quesabes.uy**, si no hay otra vía y el organismo atiende por ahí.

**Correo.** Sale por SMTP desde el buzón del dueño, con un transporte separado del mailer de alertas. Así el organismo le escribe a una persona, la respuesta llega al mismo hilo y la cédula no pasa por el proveedor de correo del sitio. El dueño lo confirmó el 25-12-2026. El transporte distingue «rechazado» de «no se sabe si salió».

**ASSE** empieza por correo, con un pedido de una sola compra. Su [protocolo](https://www.asse.com.uy/contenido/Transparencia-8491) recibe pedidos por correo, pero pide firma digital. La UAIP obliga a tramitar el pedido por cualquier vía (resolución 6/021). La prueba dice cuál de las dos cosas pasa. El resto de sus casos espera. Los libera una respuesta o una negativa sobre el fondo. Una derivación cambia el canal y también los libera. Si el plazo vence, decide el dueño.

**quesabes.uy y SAIP.** Los envía un script determinístico en la OMEN 15, en una ventana propia de Chrome, con la sesión que el dueño dejó abierta. Toma la cola y devuelve el resultado por una API con token. Si la sesión está cerrada, el pedido pasa a `needs_owner` y el dueño recibe el texto y el enlace directo. Lo mismo ocurre ante un captcha o un formulario distinto al esperado. El script nunca intenta sortearlos.

El enlace con el texto cargado admite 8.000 caracteres y falla con 12.000 (medido el 25-12-2026). El texto codificado se limita a 7.500: las compras que no caben esperan.

El envío automático en quesabes.uy se activa cuando DATA Uruguay lo acepta. Hasta entonces, el dueño recibe el enlace con el texto cargado y lo envía con un clic.

### 5. Estado

Colección nueva `info_requests`, un documento por pedido: autoridad, canal, compras con sus anomalías, texto sin identidad, fechas, vencimiento, referencia externa y estado.

| Estado | Significa |
|---|---|
| `scheduled` | Avisado, en las 24 horas |
| `sending` | Tomado por un proceso |
| `sent` | Enviado, corre el plazo |
| `needs_owner` | Falta una acción del dueño |
| `answered`, `denied`, `redirected` | Respuesta del organismo |
| `overdue` | Venció sin respuesta |
| `cancelled` | Cancelado |
| `failed` | El servidor lo rechazó o el correo rebotó |
| `uncertain` | No se sabe si salió |

Un índice único sobre el número de compra impide repetir un caso. El paso a `sending` es atómico. Un corte durante el envío deja `uncertain`: el sistema avisa y no reintenta. Un `failed` tampoco se reintenta solo: hay que corregir la dirección y liberarlo.

El vencimiento cuenta días hábiles de Uruguay, con feriados. Al vencer, el dueño recibe un aviso con enlaces firmados para marcar «respondió», «negó», «derivó» o «pidió prórroga». Esos enlaces también van en el aviso de envío. La primera versión no lee el buzón. Desde el 26-12-2026 sí: ver [pedidos sin respuesta](2026-12-26-pedidos-sin-respuesta-design.md).

Otros dos enlaces firmados cierran los casos manuales:

- «Ya lo envié» lleva `needs_owner` o `uncertain` a `sent`. Acepta la dirección pública del pedido y arranca el plazo.
- «Rebotó» o «no salió» lleva `sent` o `uncertain` a `failed`.

El aviso de vencimiento pregunta primero si el correo rebotó. La ficha publica «sin respuesta» sólo después de que el dueño lo confirma. Un organismo que no recibió el pedido no puede figurar como incumplidor.

### 6. Ficha pública

El panel «Pedí los documentos de esta compra» muestra el pedido del sitio: fecha, canal, vencimiento y estado. Enlaza a quesabes.uy si el pedido está ahí. No muestra quién firma ni los estados internos. `scheduled`, `sending`, `needs_owner`, `failed`, `uncertain` y `cancelled` no se publican. Textos en español e inglés.

## Configuración

- `INFO_REQUESTS_ENABLED`, apagado por defecto. Apagado, el job sólo escribe en el log qué enviaría.
- Identidad, buzón del dueño, secreto de los enlaces y token de la API: en el `.env` del servidor. El dueño carga su identidad. Si falta un dato, no sale nada.
- El secreto de los enlaces va también en `app/.env`, con el mismo valor: el job firma y el servidor web comprueba. El job prueba un enlace contra el sitio antes de avisar y antes de enviar. Si no anda, no sale nada.

## Etapas

1. **Correo:** selección, texto, aviso, cancelación, envío, plazo y ficha.
2. **quesabes.uy:** enlace de un clic, y envío automático si DATA Uruguay acepta.
3. **SAIP:** primero una prueba con la sesión del dueño, sin enviar, para conocer el formulario. Después, el script.

Cada etapa se despliega sola. Mientras un canal no existe, sus organismos no entran en la selección. La etapa 1 corrige además [shared/context.md](../../../shared/context.md) y el comentario de `shared/info-request.ts`, que dicen que el sitio nunca envía pedidos.

## Cómo se comprueba

- Tests puros: filtro, topes, agrupación, texto, días hábiles, firma de enlaces y transiciones de estado.
- Un test comprueba que ningún texto guardado ni respuesta pública contiene la identidad.
- Un test corta el proceso durante el envío y verifica que no hay un segundo envío.
- Una corrida en seco contra producción muestra los casos elegidos y su duración.
- El primer envío real va al buzón del dueño. El segundo es el de ASSE.
- La ficha se revisa a 360 px.

## Queda a criterio de quien construye

Nombres de archivos y campos, forma de la página de cancelación, fuente de la lista de feriados y formato exacto de los avisos.
