/** Cada población sin nada para hacer se vuelve a mirar a la media hora. */
export const IDLE_PAUSE_MS = 30 * 60_000;

/**
 * Cuánto espera el job entre dos tandas.
 *
 * Buscar trabajo cuesta un recorrido de 90.000 fichas. Con la cola vacía, la pausa corta lo repetía
 * cada 3 segundos: 14.557 recorridos en 17 horas, más de la mitad del procesador de Mongo el
 * 27-12-2026. La espera larga llega sólo cuando todas las poblaciones salieron vacías, una tras otra.
 * Las poblaciones se turnan: la espera se reparte entre ellas.
 */
export function createBatchPause(populations: number, pauseMs: number, idleMs = IDLE_PAUSE_MS) {
  let emptyBatches = 0;
  return (touched: number): number => {
    emptyBatches = touched > 0 ? 0 : emptyBatches + 1;
    return emptyBatches >= populations ? Math.max(idleMs / populations, pauseMs) : pauseMs;
  };
}
