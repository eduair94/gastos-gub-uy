import { ReleaseModel } from "./models/release";
import { SupplierContactModel } from "./models/supplier_contacts";
import { rutFromSupplierId } from "./utils/supplier-id";

/**
 * Un proveedor puede figurar en una adjudicación pendiente, o compartir la compra con un ganador.
 * Antes de quitar «sin adjudicaciones», comprobá el estado de SU adjudicación, aunque falte el monto.
 */
export async function confirmedWinners(ids: readonly unknown[]): Promise<string[]> {
  if (!ids.some(id => typeof id === "string" && rutFromSupplierId(id))) {
    throw new Error("No hay ningún RUT adjudicado en releases: se conserva la última lectura");
  }
  const marked = await SupplierContactModel.distinct("rut", { neverAwarded: true });
  const pending = new Set(marked);
  // Buscá la grafía que llegó, incluso si el código termina con un salto de línea.
  const matches = ids.filter((id): id is string =>
    typeof id === "string" && pending.has(rutFromSupplierId(id) ?? ""));
  if (!matches.length) return [];

  const winners = new Set<string>();
  const releases = ReleaseModel.find(
    { tag: "award", "awards.suppliers.id": { $in: matches } },
    { "awards.status": 1, "awards.suppliers.id": 1 },
  ).lean();
  for await (const release of releases) {
    for (const award of release.awards ?? []) {
      if (award?.status !== "active") continue;
      for (const supplier of award.suppliers ?? []) {
        const rut = typeof supplier?.id === "string" ? rutFromSupplierId(supplier.id) : null;
        if (rut && pending.has(rut)) winners.add(rut);
      }
    }
  }
  return [...winners];
}
