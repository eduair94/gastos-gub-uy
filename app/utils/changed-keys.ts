/**
 * Los campos de un formulario que difieren de lo que confirmó el servidor.
 *
 * Sin respuesta del servidor no hay cambios: el formulario muestra valores de fábrica, y guardarlos
 * pisaría lo que la persona ya eligió.
 */
export function changedKeys<T extends object>(before: T | null, now: T): (keyof T)[] {
  if (!before) return []
  return (Object.keys(now) as (keyof T)[]).filter(key => JSON.stringify(now[key]) !== JSON.stringify(before[key]))
}
