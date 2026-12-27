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
  /** Lo mismo adentro de un menú, un diálogo o el asistente: ahí todo está más junto. */
  panelBand: 36,
  /** Parte mínima de su caja que le queda a una zona que se desplaza y tiene más para mostrar. */
  scroller: 0.5,
  /** Hueco debajo de una columna mientras la de al lado sigue. */
  column: 320,
  /** Una columna más angosta que esto es una etiqueta, no una columna. */
  minColumn: 200,
  /** Alto de un mapa o de un dibujo, como parte del alto de la pantalla. */
  map: 0.75,
}
