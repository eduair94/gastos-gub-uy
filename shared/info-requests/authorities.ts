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

/**
 * Por clave de `requestAuthorityKey`. Verificado en el sitio de cada organismo el 25-12-2026.
 *
 * Sin fila, porque no publican una dirección para pedidos: OSE (66) y ANEP (25) usan un formulario
 * web propio, y el sitio del Parlamento (1-3) rechaza la consulta automática. Una dirección general
 * de contacto no sirve.
 *
 * El dictamen 6/013 de la UAIP admite el pedido por correo. La resolución 6/021 obliga a tramitarlo
 * aunque llegue a la casilla de un funcionario.
 */
export const REQUEST_AUTHORITIES: Readonly<Record<string, RequestAuthority>> = {
  "3": {
    name: "Ministerio de Defensa Nacional",
    channel: "email",
    address: "infopublica@mdn.gub.uy",
    sourceUrl: "https://www.gub.uy/ministerio-defensa-nacional/institucional/transparencia",
    verifiedAt: "2026-12-25",
  },
  "4": {
    name: "Ministerio del Interior",
    channel: "saip",
    sourceUrl: "https://www.gub.uy/ministerio-interior/institucional/transparencia",
    verifiedAt: "2026-12-25",
  },
  // La casilla es de la responsable de transparencia pasiva: revisala cuando cambie el cargo.
  "12": {
    name: "Ministerio de Salud Pública",
    channel: "email",
    address: "idelgado@msp.gub.uy",
    sourceUrl: "https://www.gub.uy/ministerio-salud-publica/institucional/transparencia",
    verifiedAt: "2026-12-25",
  },
  "27": {
    name: "Instituto del Niño y Adolescente del Uruguay",
    channel: "saip",
    sourceUrl: "https://www.inau.gub.uy/documentos/solicitud-de-acceso-la-informacion-publica-saip-0",
    verifiedAt: "2026-12-25",
  },
  // Su protocolo pide firma digital en los pedidos por correo. Por eso empieza con una prueba.
  "29": {
    name: "Administración de los Servicios de Salud del Estado",
    channel: "email",
    address: "unidaddetransparencia@asse.com.uy",
    sourceUrl: "https://www.asse.com.uy/contenido/Transparencia-8491",
    verifiedAt: "2026-12-25",
    trial: true,
  },
};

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
