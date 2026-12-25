/**
 * Por qué vía recibe cada organismo un pedido de la Ley 18.381.
 *
 * Una fila entra sólo si el propio organismo publica la vía en su sitio. Sin fila no hay pedido.
 */
export type RequestChannel = "email" | "saip" | "quesabes";

export interface RequestAuthority {
  name: string;
  channel: RequestChannel;
  /** Dirección de transparencia. Obligatoria en el canal `email`. */
  address?: string | undefined;
  /** La página oficial que publica la vía. */
  sourceUrl: string;
  verifiedAt: string;
  /** El primer pedido lleva una sola compra y frena el resto hasta que el organismo conteste. */
  trial?: boolean | undefined;
}

export const REQUEST_AUTHORITIES: Readonly<Record<string, RequestAuthority>> = {};

/**
 * Quién responde por una unidad compradora: su inciso. En el Poder Legislativo y en los
 * departamentos (80 a 98) cada unidad es un cuerpo distinto y responde por sí misma.
 */
export function requestAuthorityKey(buyerId: string | null | undefined): string | null {
  if (!buyerId) return null;
  const inciso = buyerId.split("-")[0]!;
  const ownBody = inciso === "1" || (Number(inciso) >= 80 && Number(inciso) <= 98);
  return ownBody ? buyerId : inciso;
}
