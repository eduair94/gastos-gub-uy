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
 */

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

/** El valor de un renglón en su propia moneda. */
const itemRawValue = (item: string) => ({
  $multiply: [{ $ifNull: [`${item}.unit.value.amount`, 0] }, effectiveQuantity(item)],
});

/** El renglón en curso después de `$unwind: "$awards"` y `$unwind: "$awards.items"`. */
export const UNWOUND_ITEM_RAW = itemRawValue("$awards.items");

const awardRawValue = (award: string) => ({
  $sum: { $map: { input: { $ifNull: [`${award}.items`, []] }, as: "item", in: itemRawValue("$$item") } },
});

/** La suma de todos los renglones de la compra, cada uno en su moneda. */
const RELEASE_RAW_TOTAL = {
  $sum: { $map: { input: { $ifNull: ["$awards", []] }, as: "award", in: awardRawValue("$$award") } },
};

/** Lo que lleva un renglón a `total`. Va en un `$addFields: { _fx }` ANTES del primer `$unwind`. */
export const itemScale = (total: unknown) => ({
  $let: {
    vars: { raw: RELEASE_RAW_TOTAL },
    in: { $cond: [{ $gt: ["$$raw", 0] }, { $divide: [total, "$$raw"] }, 0] },
  },
});

export const FX_SCALE = itemScale("$amount.primaryAmount");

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
