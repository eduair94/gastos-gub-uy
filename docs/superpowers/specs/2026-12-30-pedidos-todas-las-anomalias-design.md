# Pedidos por todas las anomalías y respuesta integrada

Fecha: 2026-12-30. Estado: pedido por el dueño el 30-12-2026. Continúa [pedidos automáticos](2026-12-25-pedidos-automaticos-design.md) y [pedidos sin respuesta](2026-12-26-pedidos-sin-respuesta-design.md).

## Qué se pide

1. Pedir información por todas las anomalías.
2. Enviar tantos pedidos como se pueda.
3. Integrar la respuesta en la anomalía, sin trabajo manual.

## Lo que no puede pasar

- La cédula o el domicilio de quien firma aparecen en el sitio, en la base o en un log. Tampoco van en el texto que recibe la IA.
- El sitio atribuye al organismo una frase que no escribió.
- Un tercero publica algo en el sitio con un correo falso. El número de compra es público.
- Una respuesta mal leída termina en una nota que acusa al organismo de no contestar.

## Medición del 30-12-2026

La base tiene 7.355 anomalías de precio con veredicto. La IA explicó 7.001. Quedan 354: 109 `no` y 245 `uncertain`.

Son unas 346 compras de 26 organismos. ASSE tiene 102, el Ministerio del Interior 76 y Defensa 47.

## Qué cambia

| Regla | Antes | Ahora |
|---|---|---|
| Qué se pide | veredicto `no`, doble del techo, $ 20.000 de exceso | veredicto `no` o `uncertain`, sin mínimo |
| Compras por carta | 5 | 20 |
| Cartas por organismo | 1 cada 30 días | 1 por semana |
| Cartas por semana, en total | 3 | sin tope |
| ASSE | una carta de prueba | igual que los demás |

No se pide por las 7.001 que la IA explicó: el sitio ya no las señala.

El ritmo semanal es una decisión del asistente. Más cartas por semana al mismo organismo abren más expedientes por el mismo tema y facilitan un rechazo por abuso. Con 20 compras por carta, ASSE recibe todo en seis semanas y casi todos los demás en la primera. El tope está en `LIMITS`, en [select.ts](../../../shared/info-requests/select.ts).

**La nota pública conserva el filtro anterior.** Una compra con $ 600 de exceso alcanza para pedir un documento. No alcanza para una nota contra el organismo.

El aviso al dueño y las 24 horas para cancelar siguen igual.

## La respuesta

```
buzón ─► ¿es del organismo? ─► texto sin datos personales ─► IA ─► ¿la cita está en el correo? ─► aviso ─► 24 h ─► ficha y anomalía
```

1. **Remitente.** El mensaje cuenta si Gmail autenticó el dominio (DKIM o SPF) y el dominio es del organismo. El encabezado de Gmail repite direcciones que elige quien escribe: ante una comilla o un paréntesis raro, no vale. Lo demás lo decide el dueño, como antes.
2. **Vínculo.** Está en el hilo de la carta o nombra una compra del pedido. Un acuse del portal de trámites se reconoce por su texto exacto.
3. **Texto.** Se corta la carta citada. Se borran la identidad de quien firma, todo domicilio declarado y toda cédula, correo o teléfono. Un PDF escaneado pasa por el OCR de Gemini, que recibe el archivo entero, y sólo si el correo ya se vinculó al pedido.
4. **Clasificación.** La IA elige el tipo de respuesta y una causa por artículo, con su cita. El sitio busca esa cita y publica la frase entera del original: una cita cortada puede perder un «no». Descarta la que no está, la que sale de nuestra carta y la que no entra en 800 caracteres. Sin una cita que pruebe el tipo, la respuesta queda `sin-leer` y decide el dueño.
5. **Publicación.** La ficha muestra la causa y la cita textual. Nunca un texto de la IA. El dueño puede frenarla antes o retirarla después.

| Respuesta | Efecto |
|---|---|
| Acuse del portal | Ninguno. No molesta al dueño |
| Acuse que clasificó la IA | No molesta al dueño, pero frena la nota: al vencer, pregunta |
| Prórroga | Suma 20 días hábiles, una vez |
| Contestó | Cierra el plazo. Las citas esperan 24 horas |
| Negó o derivó | Cierra el plazo. La ficha dice «contestó» hasta que pasan las 24 horas |

El dueño corrige una lectura mal hecha con el enlace «Sólo es un acuse de recibo» o «Pidió prórroga». El job no cambia lo que marcó el dueño.

Una falla de la IA se intenta otra vez durante tres días. Después lo lee el dueño.

Un pedido vencido cuyas compras no alcanzan para una nota se cierra sin preguntar. Una respuesta tardía se lee igual, hasta 180 días después del envío.

`error-carga`, `producto-distinto` e `incluye-otros` sacan la compra de «sin explicación» en todo el sitio. Las otras causas se muestran y la dejan: una urgencia no explica un precio.

El enlace decide sólo sobre el mensaje de ese aviso. Un pedido contestado vuelve a «en plazo» únicamente si ningún otro mensaje contestó ni quedó sin leer.

Un correo puede contestar dos cartas al mismo organismo. Se avisa una vez, por la carta de su hilo. En la otra queda guardado y frena la nota: al vencer, decide el dueño.

## Historial público

`/analytics/pedidos-informacion` muestra todos los pedidos enviados, del más nuevo al más viejo: organismo, fecha de envío, plazo, prórroga, estado, compras y qué contestó sobre cada precio. Se filtra por estado y por organismo, y el enlace guarda el filtro. `/pedidos` lleva a esa página.

- «Plazo vencido» sólo dice que pasó la fecha. «Sin respuesta» aparece cuando la nota está publicada. Con la nota retirada, vuelve a «plazo vencido».
- No muestra el texto de la carta ni nombra al proveedor. Tampoco los pedidos programados, cancelados, rebotados o dudosos.

## Error corregido

El portal de trámites escribe por todos los organismos desde `tramitesenlinea.gub.uy`. El 29-12-2026 tres acuses del MSP contaron también para ASSE y Defensa. Ahora el nombre del remitente decide de quién es el mensaje.

## Límites

- Un organismo sin dirección verificada no recibe pedidos. Son MGAP, ANEP, ANCAP, UTE, OSE, Colonización, Cerro Largo y Montevideo. Las demás direcciones se leyeron el 30-12-2026 en la página del organismo o en la lista de la UAIP.
- BPS y BSE piden además su propio formulario. La ley no lo exige, y pueden contestar que falta.
- Si el organismo contesta desde un dominio que no es el de su dirección, decide el dueño.
- Las respuestas que quedan dentro del portal gub.uy no se leen.
- Los `.zip`, las planillas y las imágenes sueltas cuentan como adjuntos sin leer. El aviso al dueño lo dice.
- Los documentos recibidos no se publican. Quedan en el Gmail del dueño.
