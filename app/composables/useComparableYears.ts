import { bodiesMissingIn, type BodyYears } from '#shared/utils/year-coverage'
import { registryToday } from '#shared/utils/registry-days'

const NAMES_SHOWN = 4

/** Explica por qué un año es parcial. Texto vacío: el año es comparable. */
export function usePartialYearNote() {
  const { t } = useI18n()
  // El servidor fija el año y lo manda en el payload: así el navegador no discrepa la noche del 31.
  const currentYear = useState('registry-year', () => Number(registryToday().slice(0, 4)))

  function noteFor(year: number, missing: readonly string[]): string {
    if (year >= currentYear.value) return t('years.running', { year })
    if (!missing.length) return ''
    const list = missing.slice(0, NAMES_SHOWN).join(', ')
    const n = missing.length - NAMES_SHOWN
    return n > 0 ? t('years.missingMore', { year, list, n }) : t('years.missing', { year, list })
  }

  return { currentYear, noteFor }
}

/**
 * Los años que una página compara: cuál abre por defecto, cuáles son parciales y por qué.
 * `accept` agrega una condición propia de la página para el año por defecto.
 */
export function useComparableYears(
  years: () => number[],
  bodies: () => BodyYears[],
  accept: (year: number) => boolean = () => true,
) {
  const { t } = useI18n()
  const { noteFor } = usePartialYearNote()

  const notes = computed(() => new Map(years().map(y => [y, noteFor(y, bodiesMissingIn(y, bodies()))])))
  const partialNote = (year: number | null) => year == null ? '' : notes.value.get(year) ?? ''

  /** El año comparable más reciente. */
  const defaultYear = computed<number | null>(() => {
    const complete = years().filter(y => !partialNote(y))
    return complete.findLast(accept) ?? complete.at(-1) ?? years().at(-1) ?? null
  })

  const yearTitle = (year: number) => partialNote(year) ? t('years.partialOpt', { year }) : String(year)

  /** Una variación entre dos años necesita los dos completos. */
  const comparesWithPrevious = (year: number | null) =>
    year != null && !partialNote(year) && !partialNote(year - 1)

  return { defaultYear, yearTitle, partialNote, comparesWithPrevious }
}
