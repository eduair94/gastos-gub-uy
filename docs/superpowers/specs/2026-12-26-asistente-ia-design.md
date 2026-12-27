# Asistente con IA — diseño

Fecha: 26 de diciembre de 2026. Estado: implementado.

## Objetivo

Una persona pregunta con sus palabras y recibe una respuesta con los datos del sitio. Cada dato enlaza su ficha. El asistente llega a toda la información pública del sitio, sin excepciones.

## Reglas

1. **El sitio no paga el modelo.** Quien pregunta usa su cuenta de Puter o su propia clave.
2. **La clave no llega al servidor.** El navegador llama directo al proveedor.
3. **Una sola lista de herramientas.** [packages/mcp/src/tools.ts](../../../packages/mcp/src/tools.ts) sirve al paquete stdio, a `/api/mcp` y al asistente.
4. **Las tarjetas salen del JSON de las herramientas.** Un monto de una tarjeta nunca lo escribió el modelo.
5. **El historial queda en el navegador.** Guardarlo en la cuenta es una elección de la persona.

## Alternativas

| Alternativa | A favor | En contra |
|---|---|---|
| El servidor llama al modelo con una clave del sitio | No hay nada que conectar | El sitio paga cada pregunta y queda abierto al abuso |
| **El navegador llama al modelo y pide los datos al MCP** | Sin costo para el sitio. El mismo MCP sirve a otros clientes | Hay que conectar Puter o una clave |
| Un índice de textos con vectores | Encuentra texto parecido | No suma, no filtra y envejece con cada carga diaria |

Se eligió la segunda. Es la que usan los otros sitios del dueño.

## Cómo llega a todo

| Capa | Qué cubre |
|---|---|
| Herramientas propias e informes | Las preguntas frecuentes: contratos, proveedores, organismos, alertas, llamados, Parlamento, publicaciones |
| `list_endpoints` y `call_endpoint` | Toda lectura pública que esté en el documento OpenAPI |
| `search_site` y `read_page` | El texto de las páginas escritas |

`tests/unit/openapi-coverage.test.ts` falla si una lectura de la API no está documentada. Por eso un endpoint nuevo llega solo al asistente.

## Cómo funciona

```
pregunta ─► useAssistant ─► runTurn ─► modelo (Puter o proveedor)
                               ▲            │ pide una herramienta
                               └── /api/mcp ◄┘   hasta 10 vueltas
                               │
                               ▼
              respuesta ─► tarjetas y serie por año ─► IndexedDB ─► cuenta (opcional)
```

- El formato interno es el de Chat Completions. [providers.ts](../../../app/utils/assistant/providers.ts) lo traduce para cada proveedor.
- No hay respuesta por partes. Los pasos muestran qué busca en cada momento.
- Un error viaja como código (`ChatFailure`). La interfaz pone el texto en el idioma de quien lee.
- El recuento de tarjetas usa sólo los registros que la respuesta nombra.

## Límites

- El asistente lee hasta 10 vueltas de herramientas por pregunta.
- La API pública acepta 60 pedidos por minuto y por IP. `/api/mcp` tiene su propio cupo de 60 mensajes, y cada lectura de una herramienta gasta además el cupo de su ruta (30 por minuto en las búsquedas).
- El ingreso real a Puter necesita una persona. Las pruebas usan un Puter simulado.
