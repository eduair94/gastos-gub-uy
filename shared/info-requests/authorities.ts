/**
 * Por qué vía recibe cada organismo un pedido de la Ley 18.381.
 *
 * Una fila entra sólo si la vía figura en el sitio del organismo o en la lista de responsables de
 * transparencia que publica la UAIP. Sin fila no hay pedido.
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
}

/** El portal de trámites del Estado escribe por todos los organismos desde un solo dominio. */
export const PROCEDURES_PORTAL = "tramitesenlinea.gub.uy";

/**
 * Por clave de `requestAuthorityKey`. Cada dirección se leyó en su `sourceUrl`.
 *
 * Sin fila, porque sólo aceptan un formulario propio o no publican una dirección que sirva: MGAP (7),
 * ANEP (25), ANCAP (60), UTE (61), OSE (66), Colonización (70), Cerro Largo (82-1) y
 * Montevideo (98-1). Una dirección general de contacto no sirve.
 *
 * El dictamen 6/013 de la UAIP admite el pedido por correo. La resolución 6/021 obliga a tramitarlo
 * aunque llegue a la casilla de un funcionario.
 */
export const REQUEST_AUTHORITIES: Readonly<Record<string, RequestAuthority>> = {
  "1-3": {
    name: "Comisión Administrativa del Poder Legislativo",
    channel: "email",
    address: "secretariaca@parlamento.gub.uy",
    sourceUrl: "https://catalogodatos.gub.uy/dataset/uaip-responsables_transparencia_uaip",
    verifiedAt: "2026-12-30",
  },
  "2": {
    name: "Presidencia de la República",
    channel: "email",
    address: "transparencia@presidencia.gub.uy",
    sourceUrl: "https://www.gub.uy/presidencia/institucional/transparencia",
    verifiedAt: "2026-12-30",
  },
  "3": {
    name: "Ministerio de Defensa Nacional",
    channel: "email",
    address: "infopublica@mdn.gub.uy",
    sourceUrl: "https://www.gub.uy/ministerio-defensa-nacional/institucional/transparencia",
    verifiedAt: "2026-12-25",
  },
  // Es la casilla de quien responde por la transparencia pasiva. El ministerio también atiende por SAIP.
  "4": {
    name: "Ministerio del Interior",
    channel: "email",
    address: "atencionalciudadano@minterior.gub.uy",
    sourceUrl: "https://www.gub.uy/ministerio-interior/institucional/transparencia",
    verifiedAt: "2026-12-30",
  },
  "5": {
    name: "Ministerio de Economía y Finanzas",
    channel: "email",
    address: "accesoinformacionpublica@mef.gub.uy",
    sourceUrl: "https://www.gub.uy/ministerio-economia-finanzas/institucional/transparencia",
    verifiedAt: "2026-12-30",
  },
  "6": {
    name: "Ministerio de Relaciones Exteriores",
    channel: "email",
    address: "acceso.informacionpublica@mrree.gub.uy",
    sourceUrl: "https://www.gub.uy/ministerio-relaciones-exteriores/institucional/transparencia",
    verifiedAt: "2026-12-30",
  },
  "8": {
    name: "Ministerio de Industria, Energía y Minería",
    channel: "email",
    address: "direccion.general@miem.gub.uy",
    sourceUrl: "https://www.gub.uy/ministerio-industria-energia-mineria/institucional/transparencia",
    verifiedAt: "2026-12-30",
  },
  // La casilla es de la persona responsable de transparencia: revisala cuando cambie el cargo.
  "9": {
    name: "Ministerio de Turismo",
    channel: "email",
    address: "ldiaz@mintur.gub.uy",
    sourceUrl: "https://www.gub.uy/ministerio-turismo/institucional/transparencia",
    verifiedAt: "2026-12-30",
  },
  // La casilla es de la persona responsable de transparencia: revisala cuando cambie el cargo.
  "10": {
    name: "Ministerio de Transporte y Obras Públicas",
    channel: "email",
    address: "viviana.alonso@mtop.gub.uy",
    sourceUrl: "https://www.gub.uy/ministerio-transporte-obras-publicas/institucional/transparencia",
    verifiedAt: "2026-12-30",
  },
  // La casilla es de la persona responsable de transparencia: revisala cuando cambie el cargo.
  "11": {
    name: "Ministerio de Educación y Cultura",
    channel: "email",
    address: "mauricio.vazquez@mec.gub.uy",
    sourceUrl: "https://www.gub.uy/ministerio-educacion-cultura/institucional/transparencia",
    verifiedAt: "2026-12-30",
  },
  // La casilla es de la responsable de transparencia pasiva: revisala cuando cambie el cargo.
  "12": {
    name: "Ministerio de Salud Pública",
    channel: "email",
    address: "idelgado@msp.gub.uy",
    sourceUrl: "https://www.gub.uy/ministerio-salud-publica/institucional/transparencia",
    verifiedAt: "2026-12-25",
  },
  // La casilla es de la persona responsable de transparencia: revisala cuando cambie el cargo.
  "13": {
    name: "Ministerio de Trabajo y Seguridad Social",
    channel: "email",
    address: "lbentancor@mtss.gub.uy",
    sourceUrl: "https://www.gub.uy/ministerio-trabajo-seguridad-social/institucional/transparencia",
    verifiedAt: "2026-12-30",
  },
  "14": {
    name: "Ministerio de Vivienda y Ordenamiento Territorial",
    channel: "email",
    address: "acceso.informacion@mvotma.gub.uy",
    sourceUrl: "https://www.gub.uy/ministerio-vivienda-ordenamiento-territorial/institucional/transparencia",
    verifiedAt: "2026-12-30",
  },
  "15": {
    name: "Ministerio de Desarrollo Social",
    channel: "email",
    address: "seginfo@mides.gub.uy",
    sourceUrl: "https://www.gub.uy/ministerio-desarrollo-social/institucional/transparencia",
    verifiedAt: "2026-12-30",
  },
  "16": {
    name: "Poder Judicial",
    channel: "email",
    address: "prosecscj@poderjudicial.gub.uy",
    sourceUrl: "https://www.poderjudicial.gub.uy/transparencia",
    verifiedAt: "2026-12-30",
  },
  // Atiende a las oficinas centrales. Un pedido sobre una facultad lo puede derivar.
  "26": {
    name: "Universidad de la República",
    channel: "email",
    address: "prgestion@udelar.edu.uy",
    sourceUrl: "https://udelar.edu.uy/transparencia",
    verifiedAt: "2026-12-30",
  },
  // La casilla es de la persona responsable de transparencia: revisala cuando cambie el cargo.
  "27": {
    name: "Instituto del Niño y Adolescente del Uruguay",
    channel: "email",
    address: "sabrinasilva@inau.gub.uy",
    sourceUrl: "https://www.inau.gub.uy/institucional/transparencia",
    verifiedAt: "2026-12-30",
  },
  // Su página pide además un formulario propio. La ley no lo exige.
  "28": {
    name: "Banco de Previsión Social",
    channel: "email",
    address: "secgeneral@bps.gub.uy",
    sourceUrl: "https://www.bps.gub.uy/11632/transparencia.html",
    verifiedAt: "2026-12-30",
  },
  // Su protocolo pide firma digital en los pedidos por correo. La resolución 6/021 lo obliga a tramitarlos igual.
  "29": {
    name: "Administración de los Servicios de Salud del Estado",
    channel: "email",
    address: "unidaddetransparencia@asse.com.uy",
    sourceUrl: "https://www.asse.com.uy/contenido/Transparencia-8491",
    verifiedAt: "2026-12-25",
  },
  "31": {
    name: "Universidad Tecnológica",
    channel: "email",
    address: "acceso.informacion@utec.edu.uy",
    sourceUrl: "https://utec.edu.uy/es/transparencia/transparencia-pasiva/",
    verifiedAt: "2026-12-30",
  },
  "32": {
    name: "Instituto Uruguayo de Meteorología",
    channel: "email",
    address: "transparencia.pasiva@inumet.gub.uy",
    sourceUrl: "https://www.inumet.gub.uy/institucional/transparencia/acerca-de-transparencia-en-inumet",
    verifiedAt: "2026-12-30",
  },
  // La casilla es de la persona responsable de transparencia: revisala cuando cambie el cargo.
  "33": {
    name: "Fiscalía General de la Nación",
    channel: "email",
    address: "lady.melgarejo@fiscalia.gub.uy",
    sourceUrl: "https://www.gub.uy/fiscalia-general-nacion/institucional/transparencia",
    verifiedAt: "2026-12-30",
  },
  "35": {
    name: "Instituto Nacional de Inclusión Social Adolescente",
    channel: "email",
    address: "accesoinformacion@inisa.gub.uy",
    sourceUrl: "https://catalogodatos.gub.uy/dataset/uaip-responsables_transparencia_uaip",
    verifiedAt: "2026-12-30",
  },
  "36": {
    name: "Ministerio de Ambiente",
    channel: "email",
    address: "solicitud.informacion@ambiente.gub.uy",
    sourceUrl: "https://www.gub.uy/ministerio-ambiente/politicas-y-gestion/solicitud-acceso-informacion-publica",
    verifiedAt: "2026-12-30",
  },
  // Su página pide además un formulario propio. La ley no lo exige.
  "53": {
    name: "Banco de Seguros del Estado",
    channel: "email",
    address: "apoyogestionGG@bse.com.uy",
    sourceUrl: "https://institucional.bse.com.uy/portal-institucional/institucional/transparencia/",
    verifiedAt: "2026-12-30",
  },
  "64": {
    name: "Administración Nacional de Puertos",
    channel: "email",
    address: "ureguladora@anp.com.uy",
    sourceUrl: "https://www.anp.com.uy/es/inicio/institucional/anp/transparencia",
    verifiedAt: "2026-12-30",
  },
  "65": {
    name: "Administración Nacional de Telecomunicaciones",
    channel: "email",
    address: "gestion.transparencia@antel.com.uy",
    sourceUrl: "https://antel.com.uy/institucional/transparencia-activa",
    verifiedAt: "2026-12-30",
  },
  // La casilla es de la persona responsable de transparencia: revisala cuando cambie el cargo.
  "69": {
    name: "Unidad Reguladora de Servicios de Energía y Agua",
    channel: "email",
    address: "fabiana.gomez@ursea.gub.uy",
    sourceUrl: "https://www.gub.uy/unidad-reguladora-servicios-energia-agua/institucional/transparencia",
    verifiedAt: "2026-12-30",
  },
  // La casilla es de la persona responsable de transparencia: revisala cuando cambie el cargo.
  "71": {
    name: "Unidad Reguladora de Servicios de Comunicaciones",
    channel: "email",
    address: "lceballos@ursec.gub.uy",
    sourceUrl: "https://www.gub.uy/unidad-reguladora-servicios-comunicaciones/institucional/transparencia",
    verifiedAt: "2026-12-30",
  },
  "81-1": {
    name: "Intendencia de Canelones",
    channel: "email",
    address: "acceso.informacion@imcanelones.gub.uy",
    sourceUrl: "https://www.imcanelones.gub.uy/conozca/gobierno/transparencia",
    verifiedAt: "2026-12-30",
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
