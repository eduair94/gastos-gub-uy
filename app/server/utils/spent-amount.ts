import { MAX_PLAUSIBLE_RELEASE_UYU } from '../../../shared/utils/plausible-amount'

/**
 * Qué monto de una compra cuenta como gasto, para un `$sum` o un `$avg` de Mongo.
 *
 * Quedan afuera dos casos, y cada endpoint los informa en vez de esconderlos:
 *   - un monto imposible es un error de carga (ver shared/utils/plausible-amount.ts);
 *   - un monto negativo es plata que el organismo cobra: una concesión, un alquiler, un remate.
 *
 * Es la regla de los jobs que arman las fichas y los rankings. El explorador restaba lo cobrado: el
 * 24-12-2026 la Intendencia de Montevideo daba $ 48.669 M en su ficha y $ 46.992 M en el explorador.
 */
export const IS_IMPOSSIBLE = { $gte: ['$amount.primaryAmount', MAX_PLAUSIBLE_RELEASE_UYU] }

/** Para Mongo un monto ausente es menor que 0: por eso se exige un número. */
export const IS_INCOME = { $and: [{ $isNumber: '$amount.primaryAmount' }, { $lt: ['$amount.primaryAmount', 0] }] }

/** `$sum` y `$avg` saltean el `null`, y también un monto ausente. */
export const SPENT_AMOUNT = { $cond: [{ $or: [IS_IMPOSSIBLE, IS_INCOME] }, null, '$amount.primaryAmount'] }
