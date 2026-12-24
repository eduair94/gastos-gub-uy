/**
 * Investigación · Intendencia de Montevideo — gasto discrecional y déficit.
 *
 * Foto verificada a 2026-07. Las cifras de compras salen de la base del sitio
 * (Compras Estatales / OCDS, comprador buyer.id = 98-1) y se verificaron contra el
 * portal oficial; cada contrato del ledger enlaza a su ficha. El déficit y los casos
 * mediáticos vienen de prensa citada (El Observador, Ámbito, Montevideo Portal,
 * Subrayado, La Nación, la diaria, Búsqueda) — son contexto, no dato de la base.
 *
 * "Superfluo" es un juicio editorial, no un hecho: se marca como tal, se evidencia
 * con la propia descripción del contrato y se deja el enlace para que el lector juzgue.
 * La consultoría (mayormente operativa: SAP/GRP, relleno sanitario, georreferenciación)
 * se deja FUERA del gasto discrecional, aunque sea el rubro mayor — para no inflar.
 */

export interface ImLedgerRow {
  cat: 'publicidad' | 'eventos' | 'mobiliario' | 'catering'
  ocid: string
  id: string
  date: string
  year: number
  supplier: string
  /** Real classification.description from the ficha (what was actually bought). */
  desc: string
  amount: number
}
export interface ImCategory { key: string, spend: number, contracts: number }
export interface ImNewsCase { key: string, amountText: string, source: string, url: string, date: string }

/**
 * Compras adjudicadas del comprador 98-1. Medido el 24-12-2026, con los precios en dólares ya convertidos.
 * `tests/unit/intendencia-montevideo.verify.ts` repite la medición contra la base.
 */
export const IM_STATS = {
  comprasTotal: 52758468017,
  contracts: 108288,
  medianContract: 27828,
  yearSpan: '2012–2025',
  deficit2024UYU: 3640226827,
  deficit2024USD: '82,6',
  deficit2023USD: '11,3',
  deficitAcumUSD: '497',
  deficitMult: 8,
}

/** Gasto discrecional por rubro: compras de más de $ 50.000 con un renglón del rubro. Puede haber solapamiento leve. */
export const IM_CATEGORIES: ImCategory[] = [
  { key: 'publicidad', spend: 201216740, contracts: 469 },
  { key: 'eventos', spend: 147999289, contracts: 419 },
  { key: 'mobiliario', spend: 18929320, contracts: 81 },
  { key: 'catering', spend: 18483736, contracts: 132 },
]
/** Consultoría: el rubro mayor, pero mayormente operativo — se muestra aparte, no se suma a lo discrecional. */
export const IM_CONSULTORIA = { spend: 346966464, contracts: 230 }
export const IM_DISCRECIONAL_TOTAL = IM_CATEGORIES.reduce((s, c) => s + c.spend, 0)

/** Las 15 compras discrecionales de mayor monto. `date` es la de la adjudicación. */
export const IM_LEDGER: ImLedgerRow[] = [
  { cat: 'eventos', ocid: 'ocds-yfs5dr-i382008', id: 'i382008', date: '2023-02-02', year: 2023, supplier: 'PALLADIUM S A', desc: 'Gradas para la Criolla 2023', amount: 14611816 },
  { cat: 'publicidad', ocid: 'ocds-yfs5dr-i271252', id: 'i271252', date: '2018-09-20', year: 2018, supplier: 'SIETEVEINTE S.R.L.', desc: 'Asesoramiento publicitario', amount: 13770492 },
  { cat: 'publicidad', ocid: 'ocds-yfs5dr-i384862', id: 'i384862', date: '2023-03-07', year: 2023, supplier: 'SIETEVEINTE S.R.L.', desc: 'Asesoramiento publicitario', amount: 9016393 },
  { cat: 'eventos', ocid: 'ocds-yfs5dr-i375692', id: 'i375692', date: '2023-01-13', year: 2023, supplier: 'PALLADIUM S A', desc: 'Tribunas y gradas para los desfiles de Carnaval 2023', amount: 8989728 },
  { cat: 'publicidad', ocid: 'ocds-yfs5dr-i412764', id: 'i412764', date: '2023-12-15', year: 2023, supplier: 'ISINBLU SA', desc: 'Publicidad en cartelería', amount: 8797356 },
  { cat: 'publicidad', ocid: 'ocds-yfs5dr-i309070', id: 'i309070', date: '2020-04-03', year: 2020, supplier: 'SIETEVEINTE S.R.L.', desc: 'Asesoramiento publicitario', amount: 7786885 },
  { cat: 'publicidad', ocid: 'ocds-yfs5dr-i315676', id: 'i315676', date: '2020-09-24', year: 2020, supplier: 'SIETEVEINTE S.R.L.', desc: 'Asesoramiento publicitario', amount: 7377049 },
  { cat: 'publicidad', ocid: 'ocds-yfs5dr-i298544', id: 'i298544', date: '2019-12-20', year: 2019, supplier: 'SIETEVEINTE S.R.L.', desc: 'Asesoramiento publicitario', amount: 7377049 },
  { cat: 'publicidad', ocid: 'ocds-yfs5dr-i290472', id: 'i290472', date: '2019-06-25', year: 2019, supplier: 'SIETEVEINTE S.R.L.', desc: 'Asesoramiento publicitario', amount: 6885246 },
  { cat: 'publicidad', ocid: 'ocds-yfs5dr-i244060', id: 'i244060', date: '2017-04-06', year: 2017, supplier: 'SIETEVEINTE S.R.L.', desc: 'Asesoramiento publicitario', amount: 6639344 },
  { cat: 'eventos', ocid: 'ocds-yfs5dr-i267763', id: 'i267763', date: '2018-07-25', year: 2018, supplier: 'AMATO LAURENZI MARIO HEBER', desc: 'Iluminación y máquina de humo para escenario', amount: 5650279 },
  { cat: 'publicidad', ocid: 'ocds-yfs5dr-i457033', id: 'i457033', date: '2023-11-21', year: 2023, supplier: 'SIETEVEINTE S.R.L.', desc: 'Asesoramiento publicitario', amount: 4508197 },
  { cat: 'publicidad', ocid: 'ocds-yfs5dr-i231587', id: 'i231587', date: '2016-06-14', year: 2016, supplier: 'MONTE CARLO S A', desc: 'Publicidad radial', amount: 4238800 },
  { cat: 'publicidad', ocid: 'ocds-yfs5dr-i233600', id: 'i233600', date: '2016-07-27', year: 2016, supplier: 'SAETA (Emisoras de Televisión y Anexos)', desc: 'Publicidad televisiva', amount: 3804100 },
  { cat: 'publicidad', ocid: 'ocds-yfs5dr-i326882', id: 'i326882', date: '2021-03-15', year: 2021, supplier: 'SIETEVEINTE S.R.L.', desc: 'Asesoramiento publicitario', amount: 3688525 },
]

/** Casos mediáticos (contexto verificado en prensa, no en la base de compras). */
export const IM_NEWS: ImNewsCase[] = [
  { key: 'lali', amountText: 'USD 256.478', source: 'La Nación', url: 'https://www.lanacion.com.ar/el-mundo/revuelo-y-criticas-en-uruguay-revelan-cuanto-le-pagara-la-intendencia-de-montevideo-a-lali-esposito-nid14032023/', date: '2023' },
  { key: 'tvciudad', amountText: '≈ USD 8 M/año', source: 'Montevideo Portal', url: 'https://www.montevideo.com.uy/Noticias/-Doble-discurso-y-le-cuesta-el-rating--oposicion-sobre-la-reestructura-de-TV-Ciudad-uc944684', date: '2025' },
  { key: 'camiones', amountText: '> USD 8 M', source: 'Subrayado', url: 'https://www.subrayado.com.uy/adeom-acepto-probar-camiones-recolectores-que-cuestionaba-seguridad-lema-critico-compra-imm-n959087', date: '2024' },
  { key: 'cargos', amountText: '3 cargos', source: 'la diaria', url: 'https://ladiaria.com.uy/politica/articulo/2026/5/junta-departamental-de-montevideo-aprobo-la-creacion-de-tres-cargos-de-confianza-sin-las-mayorias-requeridas-segun-el-tribunal-de-cuentas/', date: '2026' },
]

export const IM_SOURCES = [
  { label: 'El Observador — Déficit 2024 de la IM (USD 82,6 M; acumulado USD 497,4 M)', url: 'https://www.elobservador.com.uy/nacional/en-2024-la-intendencia-montevideo-tuvo-un-deficit-us-82-millones-y-tiene-un-acumulado-us-497-millones-n6007209' },
  { label: 'Ámbito — El déficit de la IM se disparó a USD 90,4 M (2024)', url: 'https://www.ambito.com/uruguay/el-deficit-la-intendencia-montevideo-se-disparo-y-enciende-alarmas-la-gestion-electa-n6164137' },
  { label: 'Montevideo Portal — Déficit de USD 18 M en 2025 (-70%)', url: 'https://www.montevideo.com.uy/Noticias/Intendencia-de-Montevideo-tuvo-deficit-de-US-18-millones-en-2025-un-70-menos-que-2024-uc956944' },
  { label: 'Búsqueda — La IM planteó dificultades financieras al futuro gobierno', url: 'https://www.busqueda.com.uy/politica/autoridades-la-intendencia-montevideo-plantearon-al-futuro-gobierno-que-enfrentan-dificultades-financieras-n5395017' },
  { label: 'Compras Estatales — cada contrato del ledger enlaza a su ficha oficial', url: 'https://www.comprasestatales.gub.uy/consultas/' },
]

const IM_CONTENT = {
  es: {
    common: {
      source: 'Compras Estatales (OCDS) · verificado ficha por ficha',
      verified: 'Fuentes verificadas',
      readMore: 'Seguir leyendo',
    },
    cat: { publicidad: 'Publicidad y comunicación', eventos: 'Eventos y espectáculos', mobiliario: 'Mobiliario y decoración', catering: 'Catering y protocolo' },
    file: { org: 'Intendencia de Montevideo', inciso: 'Comprador 98-1', period: '2012–2025' },
    kicker: 'Investigación · Gasto departamental',
    title: 'Montevideo en rojo: en qué gastó la Intendencia mientras el déficit se multiplicaba por ocho',
    dek: 'En 2024 la Intendencia de Montevideo cerró con el mayor déficit en una década — USD 82,6 millones, ocho veces el del año anterior. Mientras tanto siguió pagando publicidad, espectáculos y catering. Acá está el gasto discrecional, contrato por contrato.',
    chips: ['Déficit 2024: USD 82,6 M', 'Compras 2012–2025', 'Cada contrato con su ficha'],
    tiles: { compras: 'Compras rastreables', comprasSub: 'Comprador 98-1 · 2012–2025', deficit: 'Déficit 2024', deficitSub: 'USD 82,6 M · el mayor en 10 años', mediana: 'Contrato mediano', mult: 'Veces el déficit de 2023' },
    ctx: {
      tag: 'El contexto',
      title: 'Un déficit que se multiplicó por ocho',
      p1: 'La Rendición de Cuentas 2024 dejó a la Intendencia de Montevideo con un déficit de $3.640 millones de pesos (USD 82,6 millones según El Observador; USD 90,4 millones según Ámbito), ocho veces el de 2023 y el mayor en una década. El déficit acumulado ronda los USD 497 millones.',
      p2: 'La comuna lo atribuye a la caída de transferencias del gobierno central y a la eliminación de la Tasa de Inflamables. Ya con Mario Bergara (2025) anunció una reducción del orden del 70%, a unos USD 18 millones, mientras gestiona nuevos créditos. La pregunta de esta investigación es la otra cara: con ese rojo sobre la mesa, ¿en qué se siguió gastando lo discrecional?',
    },
    disc: {
      tag: 'Lo discrecional',
      title: 'Publicidad, espectáculos, catering, mobiliario',
      intro: 'Son los rubros que un organismo en déficit suele recortar primero. No son ilegales ni necesariamente injustificados —parte es función cultural de la comuna— pero son elásticos: se pueden postergar. Esto es lo que la Intendencia gastó en cada uno (compras con precio, 2012–2025).',
      chart: 'Gasto discrecional por rubro',
      finding: 'La consultoría es el rubro mayor (unos $ 347 millones), pero queda fuera de este conteo: en su mayoría es operativa (sistemas SAP/GRP, relleno sanitario, georreferenciación), no superflua. Preferimos no inflar la cifra.',
    },
    ledger: {
      tag: 'La evidencia',
      title: 'Quince contratos, uno por uno',
      intro: 'Las compras de mayor monto en esos cuatro rubros entre 2012 y 2025, enlazadas a su ficha en el sitio. Doce de los quince son de publicidad, y nueve de esos doce son de una misma agencia.',
      colDate: 'Fecha', colObjeto: 'Objeto', colDesc: 'Proveedor / rubro', colSup: 'Proveedor', colAmount: 'Monto', ficha: 'Ver contrato',
    },
    explore: {
      tag: 'Seguí explorando',
      title: 'Todos los contratos de la Intendencia',
      intro: 'Este informe es una foto de lo discrecional. Para ver el resto —obras, combustible, recolección, salud— entrá al detalle del organismo o al buscador.',
      allContracts: 'Ver los contratos de la Intendencia',
      compare: 'Comparar por habitante',
      search: 'Abrir en el buscador',
    },
    casos: {
      tag: 'Los casos que fueron noticia',
      title: 'Lo que ya había salido en la prensa',
      intro: 'Cuatro gastos que llegaron al debate público. No salen de la base de compras sino de la prensa citada; los sumamos como contexto.',
      lali: 'Pago a Lali Espósito por el festival gratuito «Acá estamos» en la rambla. La oposición lo llamó «pan y circo».',
      tvciudad: 'Costo anual del canal municipal TV Ciudad, cuestionado por su bajo rating mientras se pedía redirigir fondos a calles y saneamiento.',
      camiones: '16 camiones recolectores que quedaron meses sin usar por objeciones de seguridad del sindicato. «Compraron mal los camiones», dijo la oposición.',
      cargos: 'La Junta Departamental creó tres cargos de confianza sin «las mayorías requeridas», según observó el Tribunal de Cuentas.',
      note: 'Estos cuatro montos vienen de la prensa, no de una ficha: no aparecen como un contrato único identificable en los datos abiertos de compras. (La Intendencia sí compró camiones compactadores de residuos, pero en 2016, no en la compra de 2024 que se menciona.) Los dejamos como contexto, con su enlace a la nota.',
    },
    method: {
      tag: 'Cómo se hizo',
      title: 'Método y límites',
      p1: 'Las compras salen de la base del sitio (Compras Estatales, comprador 98-1). Un rubro se arma por palabras en la descripción de los renglones y cuenta las compras de más de $ 50.000. La compra entera entra en el rubro, aunque tenga otros renglones. Medido el 24 de diciembre de 2026.',
      p2: '«Superfluo» es un juicio, no un hecho. Marcamos como discrecional lo que un organismo en déficit puede postergar —publicidad, espectáculos, catering, mobiliario— y dejamos afuera la consultoría operativa. El lector abre cada ficha y juzga.',
      fix: 'Corrección del 24 de diciembre de 2026. Esta página contaba como merchandising unas remeras y gorros que son ropa de trabajo: se compraron por talle, en naranja y con reflectivo. Los sacamos. El cuadro omitía siete de las quince compras más grandes. Los precios en dólares se sumaban como pesos: el total pasó de $ 48.594 millones a $ 52.758 millones y la mediana, de $ 15.631 a $ 27.828.',
    },
    sourcesTitle: 'Fuentes',
    disclaimerTitle: 'Sobre estos datos',
    disclaimer: [
      'Este es un trabajo periodístico sobre datos abiertos, no una auditoría. Los montos de compras son los que publica el Estado; los del déficit y los casos mediáticos, los que publicó la prensa citada.',
      'Marcar un gasto como «discrecional» o «superfluo» es una lectura editorial en el contexto del déficit, no una acusación de irregularidad. Cada contrato enlaza a su fuente oficial para que cualquiera lo verifique.',
    ],
  },
  en: {
    common: {
      source: 'Compras Estatales (OCDS) · verified file by file',
      verified: 'Verified sources',
      readMore: 'Keep reading',
    },
    cat: { publicidad: 'Advertising & communications', eventos: 'Events & shows', mobiliario: 'Furniture & décor', catering: 'Catering & protocol' },
    file: { org: 'Intendencia de Montevideo', inciso: 'Buyer 98-1', period: '2012–2025' },
    kicker: 'Investigation · Departmental spending',
    title: 'Montevideo in the red: what the city government bought while its deficit multiplied eightfold',
    dek: 'In 2024 the Intendencia de Montevideo posted its biggest deficit in a decade — USD 82.6 million, eight times the year before. Meanwhile it kept paying for advertising, shows and catering. Here is the discretionary spend, contract by contract.',
    chips: ['2024 deficit: USD 82.6 M', 'Purchases 2012–2025', 'Every contract linked to its file'],
    tiles: { compras: 'Trackable purchases', comprasSub: 'Buyer 98-1 · 2012–2025', deficit: '2024 deficit', deficitSub: 'USD 82.6 M · biggest in 10 years', mediana: 'Median contract', mult: 'Times the 2023 deficit' },
    ctx: {
      tag: 'The context',
      title: 'A deficit that multiplied eightfold',
      p1: 'The 2024 accounts left the Intendencia de Montevideo with a deficit of $3,640 million pesos (USD 82.6 million per El Observador; USD 90.4 million per Ámbito), eight times that of 2023 and the largest in a decade. The accumulated deficit is around USD 497 million.',
      p2: 'The city blames falling central-government transfers and the end of a local levy. Under Mario Bergara (2025) it announced a ~70% cut, to about USD 18 million, while seeking new loans. This investigation asks the other side: with that red ink on the table, what discretionary spending carried on?',
    },
    disc: {
      tag: 'The discretionary part',
      title: 'Advertising, shows, catering, furniture',
      intro: 'These are the lines a body in deficit tends to cut first. They are not illegal or necessarily unjustified — some is the city’s cultural mandate — but they are elastic: they can be postponed. This is what the city spent on each (priced purchases, 2012–2025).',
      chart: 'Discretionary spend by category',
      finding: 'Consultancy is the biggest line (about 347 million pesos), but it is kept out of this count: most of it is operational (SAP/GRP systems, landfill, georeferencing), not superfluous. We’d rather not inflate the figure.',
    },
    ledger: {
      tag: 'The evidence',
      title: 'Fifteen contracts, one by one',
      intro: 'The largest purchases in those four categories between 2012 and 2025, linked to their record on the site. Twelve of the fifteen are advertising, and nine of those twelve went to one agency.',
      colDate: 'Date', colObjeto: 'Item', colDesc: 'Supplier / category', colSup: 'Supplier', colAmount: 'Amount', ficha: 'View contract',
    },
    explore: {
      tag: 'Keep exploring',
      title: 'All of the city government’s contracts',
      intro: 'This report is a snapshot of the discretionary part. To see the rest — public works, fuel, waste collection, health — open the agency detail or the explorer.',
      allContracts: 'See the city government’s contracts',
      compare: 'Compare per resident',
      search: 'Open in the explorer',
    },
    casos: {
      tag: 'The cases that made the news',
      title: 'What had already surfaced in the press',
      intro: 'Four expenses that reached public debate. They come from the cited press, not the procurement data; we add them as context.',
      lali: 'Payment to singer Lali Espósito for the free festival «Acá estamos» on the waterfront. The opposition called it «bread and circuses».',
      tvciudad: 'Annual cost of the municipal channel TV Ciudad, questioned for its low ratings while funds were demanded for streets and sanitation.',
      camiones: '16 refuse trucks left unused for months over union safety objections. «They bought the trucks badly,» the opposition said.',
      cargos: 'The Departmental Board created three political appointments without «the required majorities», as the Court of Auditors noted.',
      note: 'These four figures come from the press, not from a file: they do not appear as a single identifiable contract in the open procurement data. (The city did buy refuse-compactor trucks, but in 2016 — not the 2024 purchase referenced.) We keep them as context, each linked to its article.',
    },
    method: {
      tag: 'How it was done',
      title: 'Method and limits',
      p1: 'Purchases come from the site’s data (Compras Estatales, buyer 98-1). A category is built from words in the line descriptions and counts purchases over 50,000 pesos. The whole purchase counts, even if it has other lines. Measured on 24 December 2026.',
      p2: '«Superfluous» is a judgement, not a fact. We flag as discretionary what a body in deficit can postpone — advertising, shows, catering, furniture — and leave out operational consultancy. The reader opens each file and judges.',
      fix: 'Correction, 24 December 2026. This page counted as merchandising some t-shirts and hats that are workwear: they were bought by size, in orange and with reflective strips. We removed them. The table left out seven of the fifteen largest purchases. Prices in dollars were added as pesos: the total went from 48,594 to 52,758 million pesos and the median from 15,631 to 27,828.',
    },
    sourcesTitle: 'Sources',
    disclaimerTitle: 'About this data',
    disclaimer: [
      'This is data journalism over open data, not an audit. Purchase amounts are what the State publishes; the deficit and media cases are what the cited press reported.',
      'Flagging spending as «discretionary» or «superfluous» is an editorial reading in the context of the deficit, not an accusation of wrongdoing. Every contract links to its official source so anyone can check.',
    ],
  },
} as const

export function imContent(locale: string) {
  return (IM_CONTENT as Record<string, typeof IM_CONTENT.es>)[locale] ?? IM_CONTENT.es
}
