/**
 * Las guías para quien quiere venderle al Estado. Una guía es texto con fuente: cada sección enlaza
 * la página oficial de donde salió.
 *
 * Los topes de compra valen un año. En enero ARCE publica los nuevos: cambiá `PURCHASE_CAPS` y su año.
 */

type Text = Record<'es' | 'en', string>

export interface GuideSection {
  id: string
  heading: Text
  /** Párrafos antes de los pasos. */
  body?: Text[]
  /** Pasos numerados o puntos, según `ordered`. */
  items?: { title: Text, body: Text }[]
  ordered?: boolean
  /** La tabla de topes va en esta sección. */
  caps?: boolean
  /** Las páginas oficiales de donde sale la sección. */
  sources: string[]
}

export interface Guide {
  path: string
  /** El día en que se leyeron las fuentes. */
  readOn: string
  title: Text
  /** Para el buscador: hasta 60 caracteres. */
  seoTitle: Text
  description: Text
  lead: Text
  facts: { label: Text, value: Text }[]
  sections: GuideSection[]
  faq: { q: Text, a: Text }[]
  /** Páginas del sitio que siguen a la guía. */
  next: { to: string, label: Text }[]
}

const FAQ = 'https://www.gub.uy/agencia-reguladora-compras-estatales/comunicacion/publicaciones/preguntas-frecuentes-para-proveedores'
const ARCE = 'https://www.gub.uy/agencia-reguladora-compras-estatales/politicas-y-gestion'

/** Los nombres de las fuentes, para la lista al costado. */
export const GUIDE_SOURCES: Record<string, Text> = {
  'https://www.gub.uy/tramites/inscripcion-proveedor-estado-registro-unico-proveedores-estado-rupe': { es: 'Trámite de inscripción en el RUPE', en: 'RUPE registration procedure' },
  [`${FAQ}/rupe/es-proceso-inscripcion-rupe`]: { es: 'Cómo es el proceso de inscripción', en: 'How registration works' },
  [`${FAQ}/rupe/es-plazo-para-inscribirme`]: { es: 'Plazo para inscribirse', en: 'Time limit to register' },
  [`${FAQ}/rupe/luego-verificar-documentacion`]: { es: 'Qué pasa después de verificar los documentos', en: 'What happens after the documents are verified' },
  [`${FAQ}/rupe/constancia-tengo-estar`]: { es: 'Constancia de inscripción', en: 'Proof of registration' },
  [`${FAQ}/rupe/hay-algun-rubro-restringido`]: { es: 'Rubros restringidos', en: 'Restricted lines of business' },
  [`${FAQ}/rupe/cambiaron-algunos-datos`]: { es: 'Cambio de datos', en: 'Changing your data' },
  [`${FAQ}/rupe/empresa-es-extranjera`]: { es: 'Empresas extranjeras', en: 'Foreign companies' },
  [`${ARCE}/montos-adquisiciones`]: { es: 'Montos de las adquisiciones', en: 'Purchase caps' },
  [`${FAQ}/cotizacion-linea/obtengo-clave`]: { es: 'Cómo se obtiene la clave para cotizar', en: 'How to get the bidding password' },
  [`${FAQ}/cotizacion-linea/clave-para`]: { es: 'Para qué sirve la clave', en: 'What the password is for' },
  [`${FAQ}/cotizacion-linea/cotice-linea-ya`]: { es: 'Cambiar una oferta ya enviada', en: 'Changing an offer already sent' },
  [`${FAQ}/cotizacion-linea/cotizo-linea`]: { es: 'Quién ve la oferta', en: 'Who can see the offer' },
  [`${ARCE}/apertura-electronica`]: { es: 'Apertura electrónica', en: 'Electronic opening' },
  [`${ARCE}/convenio-marco`]: { es: 'Convenio marco', en: 'Framework agreement' },
  [`${FAQ}/oportunidades-negocio/es-posible`]: { es: 'Avisos de llamados por RSS', en: 'Notices of calls by RSS' },
}

/** Artículos 33 y 44 del TOCAF, en pesos. El art. 156 manda ajustarlos una vez por año con el IPC. */
export const PURCHASE_CAPS = {
  year: 2026,
  source: `${ARCE}/montos-adquisiciones`,
  rows: [
    { key: 'direct', name: { es: 'Compra directa', en: 'Direct purchase' }, general: 654_000, departments: 1_024_000, extended: 1_371_000 },
    { key: 'contest', name: { es: 'Concurso de precios', en: 'Price contest' }, general: 1_371_000, departments: 1_371_000, extended: 6_853_000 },
    { key: 'short', name: { es: 'Licitación abreviada', en: 'Abbreviated tender' }, general: 13_705_000, departments: 13_705_000, extended: 68_525_000 },
  ],
}

export const RUPE_GUIDE: Guide = {
  path: '/guias/rupe',
  readOn: '2026-12-30',
  title: { es: 'Cómo inscribirse en el RUPE', en: 'How to register in RUPE' },
  seoTitle: { es: 'RUPE: cómo inscribirse como proveedor del Estado', en: 'RUPE: how to register as a State supplier in Uruguay' },
  description: {
    es: 'Los pasos para inscribirse en el Registro Único de Proveedores del Estado: qué cuesta, qué documento sirve y en qué estado tenés que estar para ofertar.',
    en: 'The steps to register in Uruguay\'s single register of State suppliers: cost, valid identity documents and the status you need to make an offer.',
  },
  lead: {
    es: 'El RUPE es el Registro Único de Proveedores del Estado. Para que te adjudiquen una compra tenés que estar ahí. La inscripción es gratis y se hace una sola vez.',
    en: 'RUPE is the single register of State suppliers. You cannot be awarded a State purchase without it. Registration is free and you do it once.',
  },
  facts: [
    { label: { es: 'Costo', en: 'Cost' }, value: { es: 'Gratis', en: 'Free' } },
    { label: { es: 'Para ofertar', en: 'To make an offer' }, value: { es: 'Estado «en ingreso»', en: 'Status “en ingreso”' } },
    { label: { es: 'Para que te adjudiquen', en: 'To be awarded' }, value: { es: 'Estado «activo»', en: 'Status “activo”' } },
  ],
  sections: [
    {
      id: 'pasos',
      heading: { es: 'Los pasos', en: 'The steps' },
      ordered: true,
      items: [
        {
          title: { es: 'Cargá tus datos en línea', en: 'Enter your data online' },
          body: { es: 'Entrá desde el trámite oficial. Te identificás con RUT, cédula, NIE, documento extranjero o código fiscal del exterior. También necesitás un correo.', en: 'Start from the official procedure. You identify yourself with a RUT, Uruguayan ID card, NIE, foreign document or foreign tax code. You also need an email address.' },
        },
        {
          title: { es: 'Verificá los documentos', en: 'Verify the documents' },
          body: { es: 'Llevá los originales a un Punto de Atención. Puede ir el titular o un tercero autorizado. Ese tercero no necesita ser representante legal.', en: 'Take the originals to a service point. The owner or an authorised third party can go. That person does not need to be a legal representative.' },
        },
        {
          title: { es: 'Esperá la validación', en: 'Wait for the validation' },
          body: { es: 'Un escribano del Estado revisa lo que cargaste. Después tu estado pasa a «activo» y te llega un correo.', en: 'A State notary reviews what you entered. Then your status changes to “activo” and you get an email.' },
        },
      ],
      sources: ['https://www.gub.uy/tramites/inscripcion-proveedor-estado-registro-unico-proveedores-estado-rupe', `${FAQ}/rupe/es-proceso-inscripcion-rupe`],
    },
    {
      id: 'cuando',
      heading: { es: 'Cuándo inscribirte', en: 'When to register' },
      body: [
        { es: 'No hay un plazo para inscribirte. Para presentar una oferta alcanza con el estado «en ingreso». Para que te adjudiquen tenés que estar «activo».', en: 'There is no time limit to register. The status “en ingreso” is enough to make an offer. You must be “activo” to be awarded.' },
        { es: 'La validación no tiene un plazo publicado. Si ya participás de una compra, la valida el organismo que compra. Empezá antes de que aparezca el llamado que te interesa.', en: 'The validation has no published time limit. If you already take part in a purchase, the buying body does the validation. Start before the call you want appears.' },
      ],
      sources: [`${FAQ}/rupe/es-plazo-para-inscribirme`, `${FAQ}/rupe/luego-verificar-documentacion`],
    },
    {
      id: 'despues',
      heading: { es: 'Después de inscribirte', en: 'After you register' },
      items: [
        {
          title: { es: 'No hay certificado', en: 'There is no certificate' },
          body: { es: 'El RUPE no emite una constancia. Cualquier persona puede ver tu estado en la consulta pública.', en: 'RUPE does not issue a certificate. Anyone can see your status in the public search.' },
        },
        {
          title: { es: 'Vos mantenés los datos', en: 'You keep the data up to date' },
          body: { es: 'Si cambia tu dirección, tu correo o tu representante, entrá y actualizalo. Algunos cambios piden volver a un Punto de Atención.', en: 'If your address, email or representative changes, sign in and update it. Some changes require a new visit to a service point.' },
        },
      ],
      sources: [`${FAQ}/rupe/constancia-tengo-estar`, `${FAQ}/rupe/cambiaron-algunos-datos`],
    },
  ],
  faq: [
    { q: { es: '¿Cuánto cuesta inscribirse en el RUPE?', en: 'How much does RUPE registration cost?' }, a: { es: 'Nada. El trámite es gratis y se hace una sola vez.', en: 'Nothing. The procedure is free and you do it once.' } },
    { q: { es: '¿Hay rubros que no se pueden inscribir?', en: 'Are any lines of business excluded?' }, a: { es: 'No. La normativa no excluye ninguna actividad lícita.', en: 'No. The rules do not exclude any lawful activity.' } },
    { q: { es: '¿Se puede inscribir una empresa extranjera?', en: 'Can a foreign company register?' }, a: { es: 'Sí. La firma se certifica en el exterior, con apostilla y traducción.', en: 'Yes. The signature is certified abroad, with an apostille and a translation.' } },
    { q: { es: '¿Qué teléfono atiende consultas sobre el RUPE?', en: 'Who answers questions about RUPE?' }, a: { es: 'ARCE atiende en el 2604 5360 y en compras@arce.gub.uy.', en: 'ARCE answers on +598 2604 5360 and at compras@arce.gub.uy.' } },
  ],
  next: [
    { to: '/guias/compras-estatales', label: { es: 'Cómo venderle al Estado, paso a paso', en: 'How to sell to the State, step by step' } },
    { to: '/llamados', label: { es: 'Llamados abiertos ahora', en: 'Calls open now' } },
    { to: '/convenios-marco', label: { es: 'Convenios marco vigentes', en: 'Framework agreements in force' } },
  ],
}

export const PURCHASES_GUIDE: Guide = {
  path: '/guias/compras-estatales',
  readOn: '2026-12-30',
  title: { es: 'Cómo venderle al Estado uruguayo', en: 'How to sell to the Uruguayan State' },
  seoTitle: { es: 'Compras Estatales en Uruguay: cómo venderle al Estado', en: 'Uruguay State purchases: how to sell to the State' },
  description: {
    es: 'Cómo funciona Compras Estatales en Uruguay: tipos de compra y sus topes, cómo encontrar un llamado, cómo cotizar en línea y qué pasa después de la apertura.',
    en: 'How State purchasing works in Uruguay: purchase types and their caps, how to find a call, how to bid online and what happens after the opening.',
  },
  lead: {
    es: 'Los organismos publican sus compras en comprasestatales.gub.uy. Esta guía va desde el registro hasta la adjudicación. Cada sección enlaza la página oficial de donde sale.',
    en: 'State bodies publish their purchases on comprasestatales.gub.uy. This guide goes from the register to the award. Each section links the official page it comes from.',
  },
  facts: [
    { label: { es: 'Registro obligatorio', en: 'Mandatory register' }, value: { es: 'RUPE', en: 'RUPE' } },
    { label: { es: 'Dónde se cotiza', en: 'Where you bid' }, value: { es: 'En la ficha del llamado', en: 'On the page of the call' } },
    { label: { es: 'Podés cambiar la oferta', en: 'You can change the offer' }, value: { es: 'Hasta el cierre', en: 'Until the deadline' } },
  ],
  sections: [
    {
      id: 'topes',
      heading: { es: 'Los tipos de compra y sus topes', en: 'Purchase types and their caps' },
      body: [
        { es: 'El monto define el procedimiento. Un monto mayor que el de la licitación abreviada exige una licitación pública.', en: 'The amount sets the procedure. An amount over the abbreviated tender cap requires a public tender.' },
      ],
      caps: true,
      sources: [`${ARCE}/montos-adquisiciones`],
    },
    {
      id: 'pasos',
      heading: { es: 'Los pasos', en: 'The steps' },
      ordered: true,
      items: [
        {
          title: { es: 'Inscribite en el RUPE', en: 'Register in RUPE' },
          body: { es: 'Con el estado «en ingreso» ya podés ofertar. Para que te adjudiquen tenés que estar «activo».', en: 'With the status “en ingreso” you can already make an offer. You must be “activo” to be awarded.' },
        },
        {
          title: { es: 'Encontrá el llamado', en: 'Find the call' },
          body: { es: 'El portal oficial publica cada llamado y ofrece un canal RSS. En este sitio podés crear una alerta por rubro o por palabra, gratis.', en: 'The official portal publishes each call and offers an RSS feed. On this site you can create an alert by category or word, for free.' },
        },
        {
          title: { es: 'Leé el pliego', en: 'Read the tender documents' },
          body: { es: 'El pliego dice qué se compra, qué documentos piden y cómo puntúan las ofertas. Mirá también las aclaraciones: pueden cambiar la fecha de cierre.', en: 'The documents say what is bought, which papers are required and how offers are scored. Check the clarifications too: they can change the deadline.' },
        },
        {
          title: { es: 'Pedí la clave para cotizar', en: 'Get the bidding password' },
          body: { es: 'Entrá por la ficha del llamado y elegí «Olvidó su contraseña/Solicitar contraseña» con tu RUT. Esta clave no es la del RUPE.', en: 'Enter through the page of the call and choose “Olvidó su contraseña/Solicitar contraseña” with your RUT. This password is not the RUPE one.' },
        },
        {
          title: { es: 'Cotizá en línea', en: 'Bid online' },
          body: { es: 'Podés cambiar la oferta hasta la fecha de cierre. Hasta la apertura sólo la ves vos.', en: 'You can change the offer until the deadline. Only you can see it until the opening.' },
        },
        {
          title: { es: 'Mirá la apertura', en: 'Watch the opening' },
          body: { es: 'En una apertura electrónica, las ofertas quedan a la vista de todos los participantes. Después el organismo evalúa y publica la resolución.', en: 'In an electronic opening, every participant can see the offers. Then the body evaluates them and publishes the decision.' },
        },
      ],
      sources: [
        `${FAQ}/rupe/es-plazo-para-inscribirme`, `${FAQ}/oportunidades-negocio/es-posible`, `${FAQ}/cotizacion-linea/obtengo-clave`, `${FAQ}/cotizacion-linea/clave-para`,
        `${FAQ}/cotizacion-linea/cotice-linea-ya`, `${FAQ}/cotizacion-linea/cotizo-linea`, `${ARCE}/apertura-electronica`,
      ],
    },
    {
      id: 'convenios',
      heading: { es: 'Venderle a todos los organismos a la vez', en: 'Selling to every State body at once' },
      body: [
        { es: 'Un convenio marco es un solo llamado para muchos organismos. Mientras está vigente, cualquiera compra directo en la Tienda Virtual. Para entrar hay que ofertar cuando se abre el llamado del convenio.', en: 'A framework agreement is a single call for many bodies. While it is in force, any of them buys directly in the Tienda Virtual. To join, you must make an offer when the call for the agreement opens.' },
      ],
      sources: [`${ARCE}/convenio-marco`],
    },
  ],
  faq: [
    { q: { es: '¿La clave del RUPE sirve para cotizar?', en: 'Does the RUPE password work for bidding?' }, a: { es: 'No. Se cotiza en el SICE, que tiene su propia clave. Pedila desde la ficha del llamado.', en: 'No. Bidding is done in SICE, which has its own password. Request it from the page of the call.' } },
    { q: { es: '¿Puedo corregir una oferta que ya mandé?', en: 'Can I correct an offer I already sent?' }, a: { es: 'Sí, hasta la fecha y la hora de cierre del llamado.', en: 'Yes, until the closing date and time of the call.' } },
    { q: { es: '¿Los otros oferentes ven mi precio?', en: 'Can other bidders see my price?' }, a: { es: 'No antes de la apertura. Después lo ven todos los que participaron.', en: 'Not before the opening. After it, everyone who took part can.' } },
    { q: { es: '¿Cada cuánto cambian los topes?', en: 'How often do the caps change?' }, a: { es: 'Una vez por año, con la variación del Índice de Precios al Consumo. Lo ordena el artículo 156 del TOCAF.', en: 'Once a year, with the change in the Consumer Price Index. Article 156 of TOCAF orders it.' } },
  ],
  next: [
    { to: '/llamados', label: { es: 'Llamados abiertos, con alertas gratis', en: 'Open calls, with free alerts' } },
    { to: '/guias/rupe', label: { es: 'Cómo inscribirse en el RUPE', en: 'How to register in RUPE' } },
    { to: '/convenios-marco', label: { es: 'Convenios marco y su vencimiento', en: 'Framework agreements and their expiry' } },
    { to: '/investigaciones/nichos-para-venderle-al-estado', label: { es: 'Rubros con pocos oferentes', en: 'Categories with few bidders' } },
    { to: '/contactos', label: { es: 'Contactos de las oficinas de compras', en: 'Contacts of the purchasing offices' } },
    { to: '/comparativa', label: { es: 'Servicios de alertas comparados', en: 'Alert services compared' } },
  ],
}
