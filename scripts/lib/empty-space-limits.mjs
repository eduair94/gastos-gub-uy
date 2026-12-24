/** Pantallas donde se mide: escritorio, tableta y teléfono. */
export const SCREENS = [
  { name: 'escritorio', width: 1440, height: 900 },
  { name: 'tableta', width: 1024, height: 768 },
  { name: 'telefono', width: 390, height: 844 },
]

/**
 * Topes en píxeles CSS. Bajarlos es una mejora. Subirlos tapa un defecto:
 * arreglá la página.
 */
export const LIMITS = {
  /** Franja del contenido sin nada pintado de lado a lado. */
  band: 160,
  /** Hueco debajo de una columna mientras la de al lado sigue. */
  column: 320,
  /** Una columna más angosta que esto es una etiqueta, no una columna. */
  minColumn: 200,
  /** Alto de un mapa o de un dibujo, como parte del alto de la pantalla. */
  map: 0.75,
}
