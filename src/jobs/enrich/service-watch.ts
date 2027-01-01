/** El primer corte espera poco: un reinicio del buscador dura segundos. */
export const SHORT_OUTAGE_MS = 2 * 60_000;
/** Un corte que sigue es una caída o un bloqueo: insistir gasta búsquedas. */
export const LONG_OUTAGE_MS = 60 * 60_000;

/** La última falla, entre paréntesis y corta: un proveedor puede contestar una página entera. */
function reasonText(reason: unknown): string {
  if (reason === undefined) return "";
  const text = reason instanceof Error ? reason.message : String(reason);
  return ` (la última: ${text.replace(/\s+/g, " ").slice(0, 200)})`;
}

/**
 * Detecta un servicio caído por fallas seguidas. Cada servicio lleva su cuenta: con el juez muerto,
 * el buscador sigue respondiendo y taparía la falla.
 *
 * Con diez búsquedas a la vez, un solo segundo sin servicio ya son diez fallas seguidas. El 29-12-2026
 * un reinicio del buscador en un deploy avisó a Sentry y frenó el job una hora (GASTOS-GUB-X).
 */
export function createServiceWatch(limit: number, now: () => number = Date.now) {
  const streaks = new Map<string, number>();
  /** El último corte de cada servicio, y si el servicio respondió después. */
  const cuts = new Map<string, { at: number; answered: boolean }>();
  let down: { service: string; streak: number; reason: string } | null = null;
  return {
    /** `reason` es la falla: sin ella el aviso dice que el servicio no responde y no por qué. */
    report(service: string, ok: boolean, reason?: unknown): void {
      const streak = ok ? 0 : (streaks.get(service) ?? 0) + 1;
      streaks.set(service, streak);
      // La marca queda puesta: un éxito tardío de otro trabajador no la borra.
      if (streak >= limit) down ??= { service, streak, reason: reasonText(reason) };
      const cut = cuts.get(service);
      if (ok && !down && cut) cut.answered = true;
    },
    outage: (): string | null => down && `${down.service}: ${down.streak} fallas seguidas${down.reason}`,
    /**
     * Cierra el corte y dice qué hacer. Un corte aislado espera poco y no avisa. Avisa si el servicio
     * no respondió desde el corte anterior, o si el anterior fue hace menos de una hora.
     */
    settle(): { alert: boolean; waitMs: number } {
      if (!down) return { alert: false, waitMs: 0 };
      const last = cuts.get(down.service);
      const alert = last !== undefined && (!last.answered || now() - last.at < LONG_OUTAGE_MS);
      cuts.set(down.service, { at: now(), answered: false });
      streaks.clear();
      down = null;
      return { alert, waitMs: alert ? LONG_OUTAGE_MS : SHORT_OUTAGE_MS };
    },
  };
}
