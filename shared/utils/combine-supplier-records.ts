import { rutFromSupplierId, supplierIdsForRut } from "./supplier-id";

/** Lo que una ficha de `supplier_patterns` aporta al total de la empresa. */
export interface SupplierRecord {
  supplierId: string;
  totalContracts: number;
  totalValue: number;
  years?: number[] | undefined;
  buyers?: string[] | undefined;
  directAwardCount?: number | undefined;
  tenderAwardCount?: number | undefined;
  lastUpdated?: Date | string | null | undefined;
}

/** Los totales de una empresa: la suma de todas las fichas de su RUT. */
export interface CombinedSupplier {
  /** El id de la única URL que se indexa. */
  canonicalId: string;
  /** Los códigos que se sumaron, sin los que sólo difieren en un espacio. */
  supplierIds: string[];
  totalContracts: number;
  totalValue: number;
  avgContractValue: number;
  years: number[];
  yearCount: number;
  buyerCount: number;
  directAwardCount: number;
  tenderAwardCount: number;
  onlyDirectAward: boolean;
}

const sum = (values: (number | undefined)[]): number => values.reduce<number>((total, n) => total + (n ?? 0), 0);

/**
 * El id que lleva la URL de una empresa con varias fichas.
 *
 * Manda el orden de grafías, no la cantidad de contratos. La cantidad cambia con cada adjudicación,
 * y la URL indexada saltaría de una ficha a la otra. `R/…` va primero: es la grafía vieja, el feed ya
 * no la escribe, y es la principal en 6.812 de los 7.246 RUT con varias fichas (31-12-2026).
 */
export function canonicalSupplierId(ids: readonly string[]): string {
  const rut = rutFromSupplierId(ids[0] ?? "");
  // Una URL pierde el espacio final del id. Esa grafía sólo se elige cuando no hay otra.
  const spellings = rut ? supplierIdsForRut(rut).filter((id) => ids.includes(id)) : [];
  const known = spellings.find((id) => id === id.trim()) ?? spellings[0];
  return (known ?? ids[0] ?? "").trim();
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Las fichas que el job todavía escribe. Reescribe todas en cada corrida, varias veces por día.
 *
 * TRAMPA: una ficha queda atrás cuando el gobierno corrige el id de una compra. Su total viejo ya está
 * en la otra ficha. El 31-12-2026, 94 fichas así inflaban la suma de su empresa, 17 de ellas casi al doble.
 */
function currentRecords(records: readonly SupplierRecord[]): SupplierRecord[] {
  const updatedAt = (r: SupplierRecord): number => (r.lastUpdated ? +new Date(r.lastUpdated) : Infinity);
  const newest = Math.max(...records.map(updatedAt).filter(Number.isFinite));
  return records.filter((r) => updatedAt(r) >= newest - DAY_MS);
}

/**
 * Suma las fichas de UN RUT. El feed cambió la grafía del id en 2025, y el job arma una ficha por grafía.
 *
 * Una compra lleva una sola grafía, así que las cuentas se suman. Los años y los organismos se repiten
 * entre fichas, así que se unen. `all` tiene que traer sólo fichas del mismo RUT.
 */
export function combineSupplierRecords(all: readonly SupplierRecord[]): CombinedSupplier {
  const records = currentRecords(all);
  const totalContracts = sum(records.map((r) => r.totalContracts));
  const totalValue = sum(records.map((r) => r.totalValue));
  const years = [...new Set(records.flatMap((r) => r.years ?? []))].sort((a, b) => a - b);
  const directAwardCount = sum(records.map((r) => r.directAwardCount));
  const tenderAwardCount = sum(records.map((r) => r.tenderAwardCount));
  return {
    // Con todas las fichas, igual que el sitemap.
    canonicalId: canonicalSupplierId(all.map((r) => r.supplierId)),
    supplierIds: [...new Set(records.map((r) => r.supplierId.trim()))],
    totalContracts,
    totalValue,
    avgContractValue: totalContracts > 0 ? totalValue / totalContracts : 0,
    years,
    yearCount: years.length,
    buyerCount: new Set(records.flatMap((r) => r.buyers ?? [])).size,
    directAwardCount,
    tenderAwardCount,
    // La misma regla de `reduceSupplierMethodMix`, sobre las cuentas de toda la empresa.
    onlyDirectAward: tenderAwardCount === 0 && directAwardCount >= 1,
  };
}

/**
 * Una fila por URL indexable: las fichas del mismo RUT quedan en la de su URL canónica.
 * La fecha es la última del grupo. Un id sin RUT queda como está.
 */
export function canonicalSupplierRows<T extends { supplierId: string; lastAwardAt?: Date | string | null | undefined }>(rows: readonly T[]): T[] {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = rutFromSupplierId(row.supplierId) ?? row.supplierId.trim();
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.values()].map((group) => {
    const latest = group.reduce((a, b) => (+new Date(b.lastAwardAt ?? 0) > +new Date(a.lastAwardAt ?? 0) ? b : a));
    return { ...latest, supplierId: canonicalSupplierId(group.map((row) => row.supplierId)) };
  });
}
