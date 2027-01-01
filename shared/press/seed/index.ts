import type { Tracking } from '../../types/tracking'
import { LEY_COMPETITIVIDAD } from './ley-competitividad'

/** Los seguimientos que se escriben a pedido y revisa un diff. El trabajo de cada media hora los lleva a la base. */
export const CURATED_TRACKINGS: readonly Tracking[] = [LEY_COMPETITIVIDAD]
