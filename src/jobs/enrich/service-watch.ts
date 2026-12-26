/**
 * Detecta un servicio caído por fallas seguidas. Cada servicio lleva su cuenta: con el juez muerto,
 * el buscador sigue respondiendo y taparía la falla.
 */
export function createServiceWatch(limit: number) {
  const streaks = new Map<string, number>();
  let outage: string | null = null;
  return {
    report(service: string, ok: boolean): void {
      const streak = ok ? 0 : (streaks.get(service) ?? 0) + 1;
      streaks.set(service, streak);
      // La marca queda puesta: un éxito tardío de otro trabajador no la borra.
      if (streak >= limit) outage ??= `${service}: ${streak} fallas seguidas`;
    },
    outage: (): string | null => outage,
    reset(): void { streaks.clear(); outage = null; },
  };
}
