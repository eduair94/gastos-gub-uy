/**
 * La tasa más alta de IVA en Uruguay es 22%. El margen cubre el redondeo de cada renglón.
 * Medido el 24-12-2026 sobre 50.244 compras: el 93% da una tasa posible. El resto trae en
 * la planilla oficial un precio unitario que era el total, o suma conceptos que no son impuesto.
 */
const MAX_RATE = 0.225
const ROUNDING = 0.005

/** Si la diferencia entre el total con impuestos y el subtotal puede ser un impuesto. */
export function isPlausibleTax(subtotal: number, total: number): boolean {
  if (!(subtotal > 0) || !Number.isFinite(total)) return false
  const rate = (total - subtotal) / subtotal
  return rate >= -ROUNDING && rate <= MAX_RATE
}
