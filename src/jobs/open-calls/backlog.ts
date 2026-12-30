import { isIntegratedCompra } from "../../../shared/integrated-buyers";

const DAY_MS = 86_400_000;

/** Un llamado que no viene del feed y se publicó antes de esto entra a la base sin alerta. */
const ALERT_DAYS = 3;

/**
 * El atraso de los llamados que el feed no publica: las compras integradas y los de otro sitio
 * (`source`). La primera corrida los trae todos juntos. Una alerta por cada uno le avisaría a un usuario
 * de llamados viejos.
 *
 * `alertBacklog` manda si existe. MEVIR lo escribe sólo en su primera corrida: el equipo que lo lee puede
 * apagarse varios días, y un llamado publicado mientras tanto sí se avisa.
 */
export function isAlertBacklog(
  call: { compraId: string; source?: string | undefined; publishDate?: Date | undefined; alertBacklog?: boolean | undefined },
  now: Date,
): boolean {
  if (call.alertBacklog !== undefined) return call.alertBacklog;
  return (Boolean(call.source) || isIntegratedCompra(call.compraId))
    && (!call.publishDate || now.getTime() - call.publishDate.getTime() > ALERT_DAYS * DAY_MS);
}
