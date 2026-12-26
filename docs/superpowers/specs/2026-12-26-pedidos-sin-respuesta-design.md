# Nota pública y contacto a periodistas cuando un pedido vence sin respuesta

Fecha: 2026-12-26. Estado: aprobado por el dueño el 26-12-2026. Continúa [pedidos automáticos](2026-12-25-pedidos-automaticos-design.md).

## Qué se pide

Un organismo no contesta un pedido de la Ley 18.381 dentro del plazo. El sitio publica una nota que explica el problema. Después el dueño les escribe a periodistas por LinkedIn. Todo sale solo.

El dueño decidió dos cosas:

1. El sistema lee su Gmail para buscar la respuesta.
2. El contacto a periodistas es por LinkedIn. No hay correo a redacciones.

## Lo que no puede pasar

- La nota acusa de no responder a un organismo que sí respondió, pidió prórroga o nunca recibió el pedido.
- La nota afirma que la compra es irregular. El precio puede ser un error de carga.
- La nota, la API o un log muestran quién firma, su cédula, su domicilio o el contenido de su correo.
- Un periodista recibe dos veces el mismo caso.

## Alternativas

| Alternativa | A favor | En contra |
|---|---|---|
| El dueño confirma cada vencimiento | No lee el buzón | No es automático |
| **El sistema lee el buzón y avisa 24 horas antes** | Automático y con freno | Una consulta mal hecha puede no ver una respuesta |
| La nota la redacta una IA | Texto variado | Puede afirmar de más, con la firma del dueño |

El dueño eligió la segunda. El texto de la nota sale de una plantilla fija.

## Cómo funciona

```
envío ─► buzón, todos los días ─► vence el plazo ─► buzón ─► sin respuesta ─► aviso ─► 24 h ─► buzón ─► nota ─► LinkedIn
                                                      │                         │
                                             hay algo o hay duda          «No publicar»
                                                      ▼
                                               decide el dueño
```

### 1. Buzón

[src/services/owner-mailbox.ts](../../../src/services/owner-mailbox.ts) abre Gmail por IMAP, en modo de sólo lectura, con la misma clave de aplicación del envío. Primero busca la carta enviada. Si no la encuentra, el buzón cuenta como ilegible: la búsqueda no prueba nada.

Después busca en «Todos», spam y papelera, desde el envío:

- mensajes del mismo hilo
- mensajes del dominio del organismo
- mensajes con el número de compra en el asunto
- rebotes que nombran la dirección del organismo
- mensajes de `gub.uy` que hablan de la Ley 18.381, salvo los de otro organismo con canal propio

La lectura es diaria desde el envío. Gmail borra spam y papelera a los 30 días: una respuesta de la primera semana no estaría al vencer. El job guarda la fecha y el dominio de cada mensaje, y si estaba en spam o papelera. Con más de 20 días sin una lectura completa, la nota no sale sola. Si Gmail oculta por IMAP alguna de las tres carpetas, el buzón cuenta como ilegible.

Un mensaje dentro del plazo se le avisa al dueño una vez. El enlace de cada aviso decide sólo sobre los mensajes que ese aviso nombra. Un acuse de recibo también cuenta como mensaje. En ese caso decide el dueño. El sistema guarda sólo el dominio y la fecha del mensaje, nunca su asunto ni su texto.

### 2. Decisión

| Resultado | Qué hace el job |
|---|---|
| Hay un mensaje sin decidir, de cualquier día del plazo | Le pregunta al dueño. No publica |
| El buzón no se lee | Le pregunta al dueño. Lo intenta otra vez cada hora |
| Pasó más de 20 días sin leer el buzón | Le pregunta al dueño. No publica |
| Ninguna compra cumple hoy el filtro | Le pregunta al dueño. No publica |
| Nada | Le manda la nota completa y espera 24 horas |

Pasadas las 24 horas, en día hábil y de 09:00 a 17:00, repite el control completo y publica lo que decía el aviso. Si cambió una compra o un artículo, borra la nota anterior antes de mandar otra. Así un enlace viejo no publica un precio corregido. El dueño puede frenar la nota antes y retirarla después con el mismo enlace.

### 3. Nota

Vive en `/investigaciones/sin-respuesta/<id>`. La arma [shared/info-requests/note.ts](../../../shared/info-requests/note.ts). El aviso y la página usan el mismo texto. Dice:

1. Qué organismo no respondió, cuándo se pidió y cuándo venció el plazo.
2. Cada compra, con su precio publicado, la diferencia con el máximo habitual y su ficha oficial.
3. Qué documentos se pidieron.
4. Los artículos 15 y 18 de la ley, con cita textual.
5. Qué no se sabe.

No nombra al proveedor: la falta de respuesta es del organismo. Cuando el dueño marca una respuesta, la nota lo dice arriba de todo.

El job sigue leyendo el buzón una vez por día después de publicar. Si llega algo, le avisa al dueño y la nota sale de la lista para periodistas hasta que él decida. También sale de la lista con 48 horas sin una lectura completa, o si hubo más de 20 días sin leer. Si el dueño retira la nota, la ficha de la compra tampoco dice que el pedido venció.

### 4. Periodistas

`GET /api/info-requests/notes` lista las notas vigentes. La ronda diaria de LinkedIn del dueño la lee y escribe los mensajes, con los topes y el registro que ya tiene. Un periodista recibe como máximo un mensaje cada 30 días, con todos los casos nuevos juntos. La lista de periodistas vive en el espacio de trabajo de LinkedIn, fuera de este repo público.

LinkedIn sólo deja escribirle a un contacto. Por eso las invitaciones salen antes del primer vencimiento, el 27-01-2027.

## Datos nuevos en `info_requests`

| Campo | Significa |
|---|---|
| `noteAfter` | Desde cuándo se puede publicar |
| `noteAt` | Cuándo se publicó |
| `noteHeldAt` | El dueño frenó o retiró la nota |
| `notePurchases` | Lo que nombra la nota: compras, artículos y diferencia del día del aviso |
| `overdueReason` | Por qué el job le preguntó al dueño |
| `mail` | Fecha y dominio de cada mensaje, y si estaba en spam o papelera |
| `mailCheckedAt` | Última lectura completa del buzón |
| `mailNotifiedAt` | Fecha del último mensaje que el dueño conoce |
| `mailDismissedAt` | El dueño dijo que los mensajes hasta esa fecha no son una respuesta |
| `mailWarned` | El último problema del buzón que el dueño conoce, con la nota publicada |
| `mailGap` | Hubo más de 20 días sin leer el buzón |
| `repliedAt` | Cuándo se marcó la respuesta |

## Cómo se comprueba

- Tests del job con una base, un correo y un buzón en memoria.
- Un test por cada fila de la tabla de decisión, y uno por la carrera entre «No publicar» y la publicación.
- Un test comprueba que la nota no contiene la identidad ni las palabras prohibidas del verificador diario.
- `--test-to-owner` manda la carta de prueba y después hace en el buzón real la misma lectura que el job.
- La página se revisa a 360 px.
