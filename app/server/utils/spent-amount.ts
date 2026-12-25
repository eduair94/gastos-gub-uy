import { IS_AMENDMENT } from '../../../shared/utils/award-amounts'
import { MAX_PLAUSIBLE_RELEASE_UYU } from '../../../shared/utils/plausible-amount'

/**
 * Qué monto de una compra cuenta como gasto, para un `$sum` o un `$avg` de Mongo.
 *
 * Quedan afuera tres casos. Un ajuste repite una compra que ya se suma. Los otros dos se informan, y ahí
 * tampoco entra un ajuste:
 *   - un monto imposible es un error de carga (ver shared/utils/plausible-amount.ts);
 *   - un monto negativo es plata que el organismo cobra: una concesión, un alquiler, un remate.
 *
 * Es la regla de los jobs que arman las fichas y los rankings. El explorador restaba lo cobrado: el
 * 24-12-2026 la Intendencia de Montevideo daba $ 48.669 M en su ficha y $ 46.992 M en el explorador.
 */
const IS_PURCHASE = { $not: IS_AMENDMENT }
export const IS_IMPOSSIBLE = { $and: [{ $gte: ['$amount.primaryAmount', MAX_PLAUSIBLE_RELEASE_UYU] }, IS_PURCHASE] }

/** Para Mongo un monto ausente es menor que 0: por eso se exige un número. */
export const IS_INCOME = { $and: [{ $isNumber: '$amount.primaryAmount' }, { $lt: ['$amount.primaryAmount', 0] }, IS_PURCHASE] }

/** Un ajuste que informa monto. La respuesta los cuenta y la página dice que no los suma. */
export const IS_PRICED_AMENDMENT = { $and: [{ $isNumber: '$amount.primaryAmount' }, { $ne: ['$amount.primaryAmount', 0] }, IS_AMENDMENT] }

/**
 * `$sum` y `$avg` saltean el `null`. Un 0 es «el registro no informa monto»: 277.000 registros lo traen, casi
 * todos llamados, y bajaban el promedio. Para Mongo un monto ausente también es menor que 0.
 */
export const SPENT_AMOUNT = { $cond: [{ $or: [IS_IMPOSSIBLE, { $lte: ['$amount.primaryAmount', 0] }, IS_AMENDMENT] }, null, '$amount.primaryAmount'] }
