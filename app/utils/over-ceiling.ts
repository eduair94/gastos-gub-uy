/** Cuántas veces supera un precio al techo habitual de su artículo. `null` si no lo supera o no hay techo. */
export function overCeiling(anomaly: { detectedValue?: unknown, expectedRange?: { max?: unknown } } | null | undefined): number | null {
  const paid = Number(anomaly?.detectedValue)
  const max = Number(anomaly?.expectedRange?.max)
  return paid > 0 && max > 0 && paid > max ? paid / max : null
}
