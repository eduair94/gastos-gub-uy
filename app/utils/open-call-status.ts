import { daysUntilDeadline } from '../../shared/utils/deadline'

interface CallTiming {
  status?: string
  tenderPeriod?: { endDate?: string | Date | null }
}

/** Los estados que no cambian con el reloj. */
const FINAL: Record<string, { key: string, tone: string }> = {
  closed: { key: 'llamados.statusClosed', tone: 'tag--neutral' },
  cancelled: { key: 'llamados.statusCancelled', tone: 'tag--neutral' },
  awarded: { key: 'llamados.statusAwarded', tone: 'tag--celeste' },
}

const RECEIVING: Record<string, { key: string, tone: string }> = {
  open: { key: 'llamados.statusOpen', tone: 'tag--activo' },
  clarification: { key: 'llamados.statusClarification', tone: 'tag--alerta' },
  amended: { key: 'llamados.statusAmended', tone: 'tag--alerta' },
}

/** Si el plazo de recepción ya pasó. Sin fecha de cierre no se sabe, y no se afirma. */
export function isCallPast(call: CallTiming, now: Date = new Date()): boolean {
  const end = call.tenderPeriod?.endDate
  return Boolean(end) && daysUntilDeadline(end, now) === null
}

/**
 * La etiqueta de un llamado. La fuente nunca marca el cierre: un llamado vencido sigue `open` o
 * `amended` para siempre. El plazo decide antes que ese estado.
 */
export function callStatus(call: CallTiming, now: Date = new Date()): { key: string, tone: string } {
  const status = call.status || 'open'
  return FINAL[status] ?? (isCallPast(call, now) ? FINAL.closed! : RECEIVING[status] ?? RECEIVING.open!)
}
