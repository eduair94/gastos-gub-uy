import { daysUntilDeadline } from '#shared/utils/deadline'

/** "Cierra hoy", "Cierra mañana" o "Cierra en 6 días". `null` si no hay plazo o si ya pasó. */
export function useDeadlineLabel() {
  const { t } = useI18n()
  return (end?: string | null): string | null => {
    const days = daysUntilDeadline(end)
    return days === null ? null : t('inbox.closesIn', { n: days }, days)
  }
}
