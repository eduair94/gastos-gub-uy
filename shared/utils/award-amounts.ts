/**
 * Cuánto de una compra le toca a cada adjudicación y a cada renglón, como expresiones de Mongo.
 *
 * TRAMPA. `amount.primaryAmount` es el total de la compra ENTERA. Sumarlo después de un `$unwind` le
 * atribuye a cada proveedor lo que ganaron los otros, y a cada artículo lo que costó el resto. El
 * 24-12-2026 eso había publicado que una empresa vendió $ 5.700 millones de fosfomicina, un rubro de
 * $ 18 millones: figuraba con un renglón en una compra de $ 5.675 millones.
 *
 * REGLA. El renglón vale su precio por su cantidad, en la proporción que ocupa dentro del total
 * convertido a pesos. La suma de los renglones devuelve siempre `amount.primaryAmount`.
 *
 * MONEDAS. 9.813 compras mezclan monedas. Sin un peso por moneda, quien vendió en dólares recibe un
 * cuarentavo de su parte. El peso sólo decide la proporción: una cotización aproximada alcanza, y en una
 * compra con una sola moneda se cancela.
 */

/**
 * Un ajuste (`awardUpdate`) repite la compra que ya está en su adjudicación. El job
 * reconcile-award-amendments.ts lleva la corrección a la adjudicación, así que sumar los dos registros
 * cuenta la compra dos veces.
 *
 * El 25-12-2026 había 7.268 ajustes con monto, por $ 23.170 M. Uno de ANCAP traía el precio por mil
 * ($ 10.850 M en vez de $ 10,8 M) y figuraba segundo entre las compras más grandes de 2026.
 *
 * 40 ajustes corrigen una adjudicación que no está en el feed. Suman $ 9 M y tampoco entran.
 *
 * El llamado con monto sí se suma: son 928 compras viejas sin registro de adjudicación aparte.
 */
export const WITHOUT_AMENDMENTS = { tag: { $ne: "awardUpdate" } };

/** La misma regla como expresión, para un `$cond`. */
export const IS_AMENDMENT = { $in: ["awardUpdate", { $ifNull: ["$tag", []] }] };

/**
 * Pesos por unidad de cada moneda, redondeados. No sirven para convertir un monto. El peso uruguayo va
 * primero: es casi todo el corpus, y Mongo compara en orden.
 */
const CURRENCY_WEIGHTS = { UYU: 1, USD: 40, EUR: 45, UYI: 6.4, UI: 6.4, UYR: 1950, GBP: 53, BRL: 7.5, CHF: 48, CAD: 29, ZAR: 2.3, ARS: 0.03 };

/**
 * La cantidad que usa src/utils/amount-calculator.ts (`item.quantity || 1`): un 0 vale 1, igual que
 * una cantidad ausente. 13.123 renglones traen 0. Con otra regla, la proporción no cierra.
 */
const effectiveQuantity = (item: string) => ({
  $let: {
    vars: { q: { $ifNull: [`${item}.quantity`, 1] } },
    in: { $cond: [{ $eq: ["$$q", 0] }, 1, "$$q"] },
  },
});

const currencyWeight = (item: string) => ({
  $switch: {
    branches: Object.entries(CURRENCY_WEIGHTS).map(([code, weight]) => ({
      case: { $eq: [`${item}.unit.value.currency`, code] }, then: weight,
    })),
    default: 1,
  },
});

/** El valor de un renglón, comparable con el de los otros renglones de la compra. */
const itemRawValue = (item: string) => ({
  $multiply: [{ $ifNull: [`${item}.unit.value.amount`, 0] }, effectiveQuantity(item), currencyWeight(item)],
});

/** El renglón en curso después de `$unwind: "$awards"` y `$unwind: "$awards.items"`. */
const UNWOUND_ITEM_RAW = itemRawValue("$awards.items");

const awardRawValue = (award: string) => ({
  $sum: { $map: { input: { $ifNull: [`${award}.items`, []] }, as: "item", in: itemRawValue("$$item") } },
});

/** La suma de todos los renglones de `awards`. */
const awardsRawTotal = (awards: string) => ({
  $sum: { $map: { input: { $ifNull: [awards, []] }, as: "award", in: awardRawValue("$$award") } },
});

const RELEASE_RAW_TOTAL = awardsRawTotal("$awards");

/** Lo que lleva un renglón a `total`. Va en un `$addFields: { _fx }` ANTES del primer `$unwind`. */
export const itemScale = (total: unknown) => ({
  $let: {
    vars: { raw: RELEASE_RAW_TOTAL },
    in: { $cond: [{ $gt: ["$$raw", 0] }, { $divide: [total, "$$raw"] }, 0] },
  },
});

export const FX_SCALE = itemScale("$amount.primaryAmount");

/**
 * Cambia cada compra por la parte de `kept`, una lista de adjudicaciones ya recortada, con su porción del
 * total. Saca la compra que quedó sin nada. Lo que sigue en el pipeline suma como si la compra fuera eso.
 */
const keepOnly = (kept: unknown) => [
  { $set: { _kept: kept } },
  { $match: { "_kept.0": { $exists: true } } },
  {
    $set: {
      "awards": "$_kept",
      // Sin precios por renglón no hay proporción: la compra vale entera, como en el resto del sitio.
      "amount.primaryAmount": {
        $let: {
          vars: { raw: RELEASE_RAW_TOTAL, kept: awardsRawTotal("$_kept") },
          in: {
            $cond: [
              { $or: [{ $eq: ["$$raw", 0] }, { $eq: ["$$raw", "$$kept"] }] },
              "$amount.primaryAmount",
              { $multiply: ["$amount.primaryAmount", { $divide: ["$$kept", { $cond: [{ $eq: ["$$raw", 0] }, 1, "$$raw"] }] }] },
            ],
          },
        },
      },
    },
  },
  { $unset: "_kept" },
];

/**
 * Sólo los renglones que nombran `pattern`.
 *
 * Una compra reúne varios asuntos. La Intendencia de Montevideo contrató en una sola las tribunas del
 * Desfile de Llamadas y las gradas de la Criolla: sumarla entera ponía $ 27,9 M en los dos eventos.
 */
export const keepMatchingLines = (pattern: string) => {
  const matches = (text: string) => ({ $regexMatch: { input: { $ifNull: [text, ""] }, regex: pattern, options: "i" } });
  return keepOnly({
    $filter: {
      input: {
        $map: {
          input: { $ifNull: ["$awards", []] },
          as: "award",
          in: {
            $mergeObjects: ["$$award", {
              items: {
                $filter: {
                  input: { $ifNull: ["$$award.items", []] },
                  as: "line",
                  cond: { $or: [matches("$$line.classification.description"), matches("$$line.description")] },
                },
              },
            }],
          },
        },
      },
      as: "award",
      cond: { $gt: [{ $size: "$$award.items" }, 0] },
    },
  });
};

/** Los proveedores de un filtro: ids, nombres exactos y patrones de nombre. */
export interface SupplierChoice { ids: string[]; exact: string[]; partial: RegExp[] }

/**
 * Sólo lo que ganaron esos proveedores.
 *
 * «Lo que facturó Prenorte» no incluye lo que ganaron otros en la misma compra. La ficha de Artigas les
 * sumaba $ 9 M ajenos a las dos empresas que nombra, y la de SIGMU, $ 89 M de Safran.
 */
export const keepAwardsOf = ({ ids, exact, partial }: SupplierChoice) => keepOnly({
  $filter: {
    input: { $ifNull: ["$awards", []] },
    as: "award",
    cond: {
      $anyElementTrue: {
        $map: {
          input: { $ifNull: ["$$award.suppliers", []] },
          as: "supplier",
          in: {
            $or: [
              { $in: ["$$supplier.id", ids] },
              { $in: ["$$supplier.name", exact] },
              ...partial.map(regex => ({ $regexMatch: { input: { $ifNull: ["$$supplier.name", ""] }, regex } })),
            ],
          },
        },
      },
    },
  },
});

/** El renglón en curso, en pesos. Necesita `_fx`. */
export const UNWOUND_ITEM_UYU = { $multiply: [UNWOUND_ITEM_RAW, "$_fx"] };

/**
 * La parte de `total` que le toca a cada adjudicación: `[{ id, name, value }]`, con el id y el nombre
 * de su proveedor. Una adjudicación tiene uno o ninguno. No necesita `$unwind` previo.
 */
export const supplierShares = (total: unknown) => ({
  $let: {
    vars: {
      total,
      shares: {
        $map: {
          input: { $ifNull: ["$awards", []] },
          as: "award",
          in: {
            id: { $arrayElemAt: ["$$award.suppliers.id", 0] },
            name: { $arrayElemAt: ["$$award.suppliers.name", 0] },
            raw: awardRawValue("$$award"),
          },
        },
      },
    },
    in: {
      $map: {
        input: "$$shares",
        as: "share",
        in: {
          id: "$$share.id",
          name: "$$share.name",
          value: {
            $cond: [
              { $eq: [{ $size: "$$shares" }, 1] },
              "$$total",
              {
                $cond: [
                  { $gt: [{ $sum: "$$shares.raw" }, 0] },
                  { $multiply: ["$$total", { $divide: ["$$share.raw", { $sum: "$$shares.raw" }] }] },
                  0,
                ],
              },
            ],
          },
        },
      },
    },
  },
});
