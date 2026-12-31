/** Cuántas veces el techo habitual tiene que valer un precio para publicarse como «sin explicación». */
export const UNEXPLAINED_MIN_EXCESS = 1.5;

/**
 * Las alertas que el sitio muestra como «sin explicación», con el proveedor al lado.
 *
 * La IA no encontró un motivo Y el precio pasa el techo habitual por una vez y media. Con sólo lo
 * primero, el 24-12-2026 eran 103 alertas: 37 pasaban el techo por menos de 25 % y había proveedores
 * señalados por un sobreprecio total de $ 170. Un exceso chico es variación de precio.
 *
 * Tampoco entra lo que el propio organismo explicó al contestar un pedido (`officialReply`).
 */
export const UNEXPLAINED_PRICE = {
  "aiVerdict.explainable": "no",
  "officialReply.explains": { $ne: true },
  "$expr": { $gte: ["$detectedValue", { $multiply: ["$expectedRange.max", UNEXPLAINED_MIN_EXCESS] }] },
} as const;
