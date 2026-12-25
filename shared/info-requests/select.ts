/** Qué compras entran en un pedido automático, y cuándo. Todo puro: el job trae los datos. */
import type { RequestAuthority } from "./authorities";
import { REPLIED_STATUSES, type RequestStatus } from "./state";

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

export const LIMITS = {
  /** Precio ÷ techo habitual. */
  ratio: 2,
  excessUyu: 20_000,
  verdictAgeHours: 48,
  /** Compras por pedido. */
  purchases: 5,
  /** Días entre dos pedidos a la misma autoridad. */
  authorityDays: 30,
  /** Pedidos cada 7 días, entre todas las autoridades. */
  weekly: 3,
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

export function qualifies(f: PriceFinding, now: Date): boolean {
  return f.versionMatches
    && f.ceiling > 0
    && f.price >= f.ceiling * LIMITS.ratio
    && f.excessUyu !== null
    && f.excessUyu >= LIMITS.excessUyu
    && f.scoredAt !== null
    && now.getTime() - f.scoredAt.getTime() >= LIMITS.verdictAgeHours * HOUR_MS;
}

/** Una compra con varios artículos va una sola vez, con todos. */
export function mergePurchases(list: Candidate[]): Candidate[] {
  const byCompra = new Map<string, Candidate>();
  for (const { authorityKey, purchase } of list) {
    const seen = byCompra.get(purchase.compraId);
    byCompra.set(purchase.compraId, seen
      ? {
          authorityKey,
          purchase: {
            ...seen.purchase,
            suppliers: [...new Set([...seen.purchase.suppliers, ...purchase.suppliers])],
            excessUyu: seen.purchase.excessUyu + purchase.excessUyu,
            items: [...seen.purchase.items, ...purchase.items],
          },
        }
      : { authorityKey, purchase });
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
  if (!authority.trial || alive.some(p => REPLIED_STATUSES.includes(p.status))) return LIMITS.purchases;
  return alive.length ? 0 : 1;
}

export function planRequests(
  candidates: Candidate[],
  prior: PriorRequest[],
  authorities: Readonly<Record<string, RequestAuthority>>,
  now: Date,
): PlannedRequest[] {
  const thisWeek = prior.filter(p =>
    p.status === "scheduled" || (p.status !== "cancelled" && p.status !== "failed" && daysSince(p, now) < 7)).length;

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
    .sort((a, b) => total(b) - total(a))
    .slice(0, Math.max(0, LIMITS.weekly - thisWeek));
}
