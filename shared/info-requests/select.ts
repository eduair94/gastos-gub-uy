/** Qué compras entran en un pedido automático, y cuándo. Todo puro: el job trae los datos. */
import type { RequestAuthority } from "./authorities";
import type { RequestStatus } from "./state";

export interface RequestItem {
  anomalyId: string;
  description: string;
  unitPrice: number;
  currency: string;
}

export interface RequestPurchase {
  compraId: string;
  releaseId: string;
  organism: string;
  subject?: string | undefined;
  suppliers: string[];
  officialUrl: string;
  /** Lo pagado por encima del techo habitual, en pesos del mes de la compra. Sólo ordena. */
  excessUyu: number;
  items: RequestItem[];
}

export interface Candidate {
  authorityKey: string;
  /** Pasa además el filtro de la nota pública. Un pedido lleva toda anomalía; una nota, sólo estas. */
  notable: boolean;
  purchase: RequestPurchase;
}

export interface PriorRequest {
  authorityKey: string;
  status: RequestStatus;
  createdAt: Date;
  notifiedAt?: Date | undefined;
  sentAt?: Date | undefined;
}

export interface PlannedRequest {
  authorityKey: string;
  purchases: RequestPurchase[];
}

/**
 * El dueño pidió el 30-12-2026 preguntar por todas las anomalías y enviar tantos pedidos como se pueda.
 * Ese día eran 354, en 346 compras de 26 organismos. Con estos topes, el organismo con más casos (ASSE,
 * 102 compras) recibe todo en seis semanas. Un pedido por semana evita que lo rechacen por abusivo.
 */
export const LIMITS = {
  /** Precio ÷ techo habitual, para la nota pública. */
  ratio: 2,
  /** Exceso en pesos, para la nota pública. */
  excessUyu: 20_000,
  verdictAgeHours: 48,
  /** Compras por pedido. */
  purchases: 20,
  /**
   * Días entre el último envío y la próxima selección. La carta sale 24 horas después del aviso y en día
   * hábil: con cinco, un organismo recibe una por semana.
   */
  authorityDays: 5,
} as const;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export interface PriceFinding {
  price: number;
  ceiling: number;
  excessUyu: number | null;
  scoredAt: Date | null;
  /** El veredicto corresponde a los datos actuales de la compra. */
  versionMatches: boolean;
}

/** Alcanza para pedir los documentos: el veredicto es de los datos actuales y lleva dos días firme. */
export function askable(f: PriceFinding, now: Date): boolean {
  return f.versionMatches
    && f.scoredAt !== null
    && now.getTime() - f.scoredAt.getTime() >= LIMITS.verdictAgeHours * HOUR_MS;
}

/** Alcanza para nombrar la compra en una nota pública si el organismo no contesta. */
export function qualifies(f: PriceFinding, now: Date): boolean {
  return askable(f, now)
    && f.ceiling > 0
    && f.price >= f.ceiling * LIMITS.ratio
    && f.excessUyu !== null
    && f.excessUyu >= LIMITS.excessUyu;
}

/** Una compra con varios artículos va una sola vez, con todos. */
export function mergePurchases(list: Candidate[]): Candidate[] {
  const byCompra = new Map<string, Candidate>();
  for (const { authorityKey, notable, purchase } of list) {
    const seen = byCompra.get(purchase.compraId);
    byCompra.set(purchase.compraId, seen
      ? {
          authorityKey,
          notable: seen.notable || notable,
          purchase: {
            ...seen.purchase,
            suppliers: [...new Set([...seen.purchase.suppliers, ...purchase.suppliers])],
            excessUyu: seen.purchase.excessUyu + purchase.excessUyu,
            items: [...seen.purchase.items, ...purchase.items],
          },
        }
      : { authorityKey, notable, purchase });
  }
  return [...byCompra.values()];
}

/** Sin resolver. No se sabe si el organismo tiene el pedido, o va a tenerlo. */
const OPEN: readonly RequestStatus[] = ["scheduled", "sending", "uncertain", "needs_owner"];

/** Días desde el último movimiento. Un pedido liberado conserva su `createdAt` y sale mucho después. */
function daysSince(p: PriorRequest, now: Date): number {
  const last = Math.max(...[p.createdAt, p.notifiedAt, p.sentAt].map(at => at?.getTime() ?? 0));
  return (now.getTime() - last) / DAY_MS;
}

/** Cuántas compras admite hoy un pedido a esta autoridad. Cero si tiene que esperar. */
function roomFor(authority: RequestAuthority | undefined, prior: PriorRequest[], now: Date): number {
  if (authority?.channel !== "email" || !authority.address) return 0;
  const alive = prior.filter(p => p.status !== "cancelled");
  // Un rebote dice que la dirección está mal. Otro pedido a la misma dirección rebota igual.
  if (alive.some(p => p.status === "failed")) return 0;
  if (alive.some(p => OPEN.includes(p.status) || daysSince(p, now) < LIMITS.authorityDays)) return 0;
  return LIMITS.purchases;
}

export function planRequests(
  candidates: Candidate[],
  prior: PriorRequest[],
  authorities: Readonly<Record<string, RequestAuthority>>,
  now: Date,
): PlannedRequest[] {
  const byAuthority = new Map<string, RequestPurchase[]>();
  for (const { authorityKey, purchase } of mergePurchases(candidates)) {
    byAuthority.set(authorityKey, [...(byAuthority.get(authorityKey) ?? []), purchase]);
  }

  const total = (r: PlannedRequest) => r.purchases.reduce((sum, p) => sum + p.excessUyu, 0);
  return [...byAuthority]
    .map(([authorityKey, purchases]) => ({
      authorityKey,
      purchases: purchases
        .sort((a, b) => b.excessUyu - a.excessUyu)
        .slice(0, roomFor(authorities[authorityKey], prior.filter(p => p.authorityKey === authorityKey), now)),
    }))
    .filter(r => r.purchases.length > 0)
    .sort((a, b) => total(b) - total(a));
}
