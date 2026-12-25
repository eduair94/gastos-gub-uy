/**
 * Qué modelo escribió el análisis semanal.
 *
 * Desde el 18-08-2026 la escalera arranca en Claude, y el informe siguió guardando «gemini» con el
 * modelo pedido, no con el que respondió. En esos informes el nombre no se sabe, y no se publica.
 */
export type AiProvider = "claude" | "gemini" | "groq";

const LADDER_FROM = Date.parse("2026-08-18T21:45:02Z");
const RECORDED_FROM = Date.parse("2026-12-25T00:00:00Z");

/** El proveedor va antes de los dos puntos. Un modelo de Gemini se anota sin prefijo. */
export function providerOf(modelUsed: string): AiProvider {
  const prefix = modelUsed.split(":")[0];
  return prefix === "claude" || prefix === "groq" ? prefix : "gemini";
}

export function knownModel(ai: { model: string; generatedAt: string | Date } | null | undefined): string | null {
  if (!ai?.model) return null;
  const at = new Date(ai.generatedAt).getTime();
  return at < LADDER_FROM || at >= RECORDED_FROM ? ai.model : null;
}
