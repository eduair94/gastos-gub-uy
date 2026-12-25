#!/usr/bin/env tsx
/**
 * Vuelve a medir las cifras centrales de /investigaciones/nichos-para-venderle-al-estado.
 *
 * Sólo lectura. Necesita MONGODB_URI. Tarda menos de dos minutos por un túnel.
 *
 *   npx tsx tests/unit/nichos-proveedores.verify.ts
 *
 * Repite tres mediciones sobre la misma ventana que publica la página:
 *   1. Cuántas compras competitivas tuvieron uno, o uno o dos oferentes.
 *   2. Cuánto más se paga por el mismo artículo según la cantidad de oferentes.
 *   3. Qué porcentaje de los llamados de cada rubro tuvo uno o dos oferentes.
 *
 * Las correcciones del registro mueven algo las cifras. Por eso compara con tolerancia.
 */
process.env.MONGO_SOCKET_TIMEOUT_MS ||= String(10 * 60 * 1000);

import assert from "node:assert/strict";

import { NICHOS_CHICOS, NICHOS_FIRMES, NICHOS_PARCIALES, PRECIO, UNIVERSO } from "../../app/data/investigaciones-nichos";
import { connectToDatabase, disconnectFromDatabase, mongoose } from "../../shared/connection/database";
import { canonicalUnit } from "../../shared/utils/units";

const DESDE = new Date("2023-12-25T00:00:00Z");
const HASTA = new Date("2026-12-26T00:00:00Z");
/** Un monto así es un error de carga: ver shared/utils/plausible-amount.ts. */
const MONTO_IMPOSIBLE = 5e10;
/** Sólo reparte el monto de una compra entre sus renglones: alcanza una cotización aproximada. */
const PESO: Record<string, number> = { UYU: 1, USD: 40, EUR: 45, UYI: 6.4, UI: 6.4, UYR: 1950, GBP: 53, BRL: 7.5, CHF: 48 };

interface Renglon { ocid: string; buyer: string; date: Date; rubro: string | undefined; code: string; unit: string; qty: number; price: number; currency: string; share: number }

const rutOf = (s: unknown): string => {
  const d = String(s ?? "").replace(/\D/g, "");
  return d.length >= 6 ? d : String(s ?? "").trim();
};
const median = (v: number[]): number => quantile(v, 0.5);
function quantile(v: number[], p: number): number {
  const s = [...v].sort((a, b) => a - b);
  const i = (s.length - 1) * p;
  const lo = Math.floor(i);
  return s[lo]! + ((s[lo + 1] ?? s[lo]!) - s[lo]!) * (i - lo);
}
function groupBy<T>(rows: T[], key: (r: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    const g = m.get(k);
    if (g) g.push(r);
    else m.set(k, [r]);
  }
  return m;
}

/** Resuelve A·x = b por eliminación de Gauss con pivote. */
function solve(A: number[][], b: number[]): number[] {
  const M = A.map((r, i) => [...r, b[i]!]);
  const n = b.length;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[p]![c]!)) p = r;
    [M[c], M[p]] = [M[p]!, M[c]!];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r]![c]! / M[c]![c]!;
      for (let k = c; k <= n; k++) M[r]![k]! -= f * M[c]![k]!;
    }
  }
  return M.map((r, i) => r[n]! / r[i]!);
}

/** Mínimos cuadrados después de restar la media de cada grupo, en vueltas alternadas. */
function withinRegression(X: number[][], y: number[], groups: string[][]): number[] {
  const Z = X.map((r, i) => [...r, y[i]!]);
  const members = groups.map(g => [...groupBy(g.map((k, i) => ({ k, i })), r => r.k).values()].map(rs => rs.map(r => r.i)));
  const k = Z[0]!.length;
  for (let round = 0; round < 30; round++) {
    for (const g of members) {
      for (const idx of g) {
        for (let j = 0; j < k; j++) {
          let s = 0;
          for (const i of idx) s += Z[i]![j]!;
          s /= idx.length;
          for (const i of idx) Z[i]![j]! -= s;
        }
      }
    }
  }
  const p = k - 1;
  const A = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  const b = new Array<number>(p).fill(0);
  for (const r of Z) {
    for (let i = 0; i < p; i++) {
      b[i]! += r[i]! * r[p]!;
      for (let j = 0; j < p; j++) A[i]![j]! += r[i]! * r[j]!;
    }
  }
  return solve(A, b);
}

async function main(): Promise<void> {
  await connectToDatabase();
  const db = mongoose.connection.db!;

  const [bidderRows, catalogRows, fxRows] = await Promise.all([
    db.collection("call_bidders").find({ found: true }, { projection: { _id: 0, ocid: 1, count: 1, buyerId: 1, "bidders.rut": 1 } }).toArray(),
    db.collection("sice_catalog").find({}, { projection: { _id: 0, code: 1, famiCode: 1, subfCode: 1, clasCode: 1, subcCode: 1 } }).toArray(),
    db.collection("exchange_rates").find({}, { projection: { month: 1, ui: 1 } }).toArray(),
  ]);
  const rubroOf = new Map(catalogRows.map(c => [String(c.code), [c.famiCode, c.subfCode, c.clasCode, c.subcCode].join(".")]));
  const ui = new Map(fxRows.filter(r => r.ui).map(r => [String(r.month ?? r._id), Number(r.ui)]));
  const lastUi = ui.get([...ui.keys()].sort().pop()!)!;
  const calls = new Map(bidderRows.map(c => [String(c.ocid), c]));

  // ---- adjudicaciones de las compras con oferentes publicados ---------------------------------
  const ocids = [...calls.keys()];
  const batches: string[][] = [];
  for (let i = 0; i < ocids.length; i += 1000) batches.push(ocids.slice(i, i + 1000));
  const awards: any[] = [];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let b = batches.pop(); b; b = batches.pop()) {
      awards.push(...await db.collection("releases").find(
        { ocid: { $in: b }, tag: "award", date: { $gte: DESDE, $lt: HASTA } },
        { projection: { _id: 0, ocid: 1, date: 1, "buyer.id": 1, "amount.primaryAmount": 1, "awards.suppliers.id": 1, "awards.items.classification.id": 1, "awards.items.quantity": 1, "awards.items.unit": 1 } },
      ).toArray());
    }
  }));

  const winners = new Map<string, Set<string>>();
  for (const r of awards) {
    const s = winners.get(r.ocid) ?? new Set<string>();
    for (const a of r.awards ?? []) for (const p of a.suppliers ?? []) s.add(rutOf(p.id));
    winners.set(r.ocid, s);
  }
  // Un organismo que nunca publicó un perdedor lista ganadores, no oferentes: no se puede medir.
  const measurable = new Set<string>();
  for (const [ocid, w] of winners) {
    const c = calls.get(ocid)!;
    if ((c.bidders ?? []).some((b: any) => b.rut && !w.has(b.rut))) measurable.add(String(c.buyerId));
  }

  const rows: Renglon[] = [];
  for (const r of awards) {
    const total = r.amount?.primaryAmount;
    if (!(total > 0) || total >= MONTO_IMPOSIBLE || /-i\d+$/.test(r.ocid) || !measurable.has(String(r.buyer?.id))) continue;
    const items = (r.awards ?? []).flatMap((a: any) => a.items ?? []);
    const raw = items.map((i: any) => (i.unit?.value?.amount || 0) * (i.quantity || 1) * (PESO[i.unit?.value?.currency] ?? 1));
    const sum = raw.reduce((s: number, v: number) => s + v, 0);
    if (!(sum > 0)) continue;
    items.forEach((i: any, k: number) => rows.push({
      ocid: r.ocid,
      buyer: String(r.buyer?.id),
      date: r.date,
      rubro: rubroOf.get(String(i.classification?.id)),
      code: String(i.classification?.id ?? ""),
      unit: canonicalUnit(i.unit?.name),
      qty: i.quantity || 1,
      price: i.unit?.value?.amount || 0,
      currency: i.unit?.value?.currency,
      share: total * raw[k] / sum,
    }));
  }
  const byCall = groupBy(rows, r => r.ocid);
  const countOf = (ocid: string): number => Number(calls.get(ocid)!.count);

  // ---- 1. universo ----------------------------------------------------------------------------
  const counts = [...byCall.keys()].map(countOf);
  const sole = counts.filter(n => n === 1).length / counts.length;
  const few = counts.filter(n => n <= 2).length / counts.length;
  console.log(`compras ${counts.length} · un oferente ${(100 * sole).toFixed(1)} % · uno o dos ${(100 * few).toFixed(1)} % · mediana ${median(counts)}`);

  // ---- 2. diferencia de precio ----------------------------------------------------------------
  const month = (d: Date): string => d.toISOString().slice(0, 7);
  const largest = new Map<string, Renglon>();
  for (const r of rows) {
    if (!r.rubro || r.price <= 1 || r.currency !== "UYU") continue;
    const k = `${r.ocid}|${r.code}|${r.unit}`;
    const prev = largest.get(k);
    if (!prev || r.qty > prev.qty) largest.set(k, r);
  }
  const priced = [...largest.values()].map(r => ({ ...r, k: `${r.code}|${r.unit}`, y: Math.log(r.price) - Math.log(ui.get(month(r.date)) ?? lastUi) }));
  const sample = [...groupBy(priced, r => r.k).values()].flatMap((g) => {
    const y = g.map(r => r.y);
    // Un código con precios muy dispersos junta productos distintos: no sirve para comparar.
    if (g.length < 8 || quantile(y, 0.75) - quantile(y, 0.25) > Math.log(2)) return [];
    const m = median(y);
    return g.map(r => ({ ...r, y: r.y - m })).filter(r => Math.abs(r.y) < Math.log(5));
  });
  const beta = withinRegression(
    sample.map((r) => {
      const n = countOf(r.ocid);
      return [+(n === 1), +(n === 2), +(n === 3), +(n === 4 || n === 5), Math.log(r.qty)];
    }),
    sample.map(r => r.y),
    [sample.map(r => r.k), sample.map(r => r.buyer), sample.map(r => String(r.date.getUTCFullYear()))],
  );
  const premium = PRECIO.map((p, i) => ({ ...p, medido: 100 * (Math.exp(beta[i]!) - 1) }));
  console.log(`renglones ${sample.length}`);
  for (const p of premium) console.log(`  ${p.key.padEnd(7)} publicado ${p.pct.toFixed(1)} · medido ${p.medido.toFixed(1)}`);

  // ---- 3. oferentes por rubro -----------------------------------------------------------------
  const niches = [...NICHOS_FIRMES, ...NICHOS_PARCIALES, ...NICHOS_CHICOS].map((n) => {
    let total = 0;
    let pocos = 0;
    for (const code of n.codes) {
      for (const [ocid, rs] of byCall) {
        const all = rs.reduce((s, r) => s + r.share, 0);
        const own = rs.reduce((s, r) => s + (r.rubro === code ? r.share : 0), 0);
        // El llamado cuenta para el rubro que pesa al menos la mitad de su monto.
        if (own / all < 0.5) continue;
        total++;
        if (countOf(ocid) <= 2) pocos++;
      }
    }
    return { name: n.name.es, n: n.n, pct: n.pocos, total, medido: 100 * pocos / total };
  });
  for (const n of niches) console.log(`  ${n.name.padEnd(38)} publicado ${n.pct} % de ${n.n} · medido ${n.medido.toFixed(0)} % de ${n.total}`);

  // ---- comparación ----------------------------------------------------------------------------
  assert.ok(Math.abs(counts.length / UNIVERSO.compras - 1) < 0.02, "cambió el universo de compras");
  assert.ok(Math.abs(sole - UNIVERSO.unSoloOferente) < 0.005, "cambió el porcentaje con un solo oferente");
  assert.ok(Math.abs(few - UNIVERSO.unoODos) < 0.005, "cambió el porcentaje con uno o dos oferentes");
  for (const p of premium) assert.ok(p.medido > p.lo && p.medido < p.hi, `la diferencia de precio con ${p.key} salió del intervalo publicado`);
  for (const n of niches) {
    assert.ok(Math.abs(n.total - n.n) <= 2, `cambió la muestra de ${n.name}`);
    assert.ok(Math.abs(n.medido - n.pct) <= 4, `cambió el porcentaje de ${n.name}`);
  }
  console.log("PASS nichos-proveedores");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => disconnectFromDatabase());
