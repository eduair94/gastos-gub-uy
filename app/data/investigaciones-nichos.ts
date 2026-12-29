/**
 * Nichos para venderle al Estado: rubros con pocos oferentes donde además ganan empresas nuevas.
 *
 * FUENTE. `releases` (adjudicaciones OCDS) y `call_bidders`, que guarda el bloque «Proveedores
 * participantes» de la ficha oficial de cada compra. El rubro es la subclase del catálogo SICE.
 *
 * FECHA. Medido el 25-12-2026 sobre 36 meses: del 25-12-2023 al 25-12-2026. La página es estática:
 * las cifras no cambian con la ingesta diaria.
 *
 * PRECIOS. En pesos de diciembre de 2026, sin IVA.
 *
 * CÓMO SE REPITE. `tests/unit/nichos-proveedores.verify.ts` vuelve a medir contra la base el
 * universo, la diferencia de precio y la cantidad de oferentes de cada rubro. Es de sólo lectura.
 * Las demás cifras se midieron una vez, el 25-12-2026: ganadores nuevos, plazos, organismos,
 * chance de ganar, alimentos y causas de los llamados sin adjudicar.
 *
 * LO QUE NO DICE. Que la falta de oferentes cause el precio más alto. Es una asociación.
 *
 * TRAMPA. La Intendencia de Montevideo queda afuera: su ficha lista ganadores y no oferentes.
 */

type Texto = { es: string, en: string }

/** El universo medido. */
export const UNIVERSO = {
  adjudicaciones: 317_950,
  compras: 17_530,
  unSoloOferente: 0.168,
  unoODos: 0.344,
  renglonesPrecio: 28_105,
}

/** Sobreprecio contra compras con seis o más oferentes. Intervalo de confianza de 95 %. */
export const PRECIO: { key: 'uno' | 'dos' | 'tres' | 'cuatro', pct: number, lo: number, hi: number }[] = [
  { key: 'uno', pct: 25.9, lo: 21.7, hi: 30.9 },
  { key: 'dos', pct: 15.1, lo: 11.8, hi: 19.8 },
  { key: 'tres', pct: 12.0, lo: 8.6, hi: 16.3 },
  { key: 'cuatro', pct: 9.0, lo: 6.0, hi: 11.8 },
]

export interface Nicho {
  /** Subclases SICE que cubre la fila. */
  codes: string[]
  name: Texto
  detail: Texto
  /** Llamados publicados y adjudicados en 12 meses. */
  llamados: number
  /** Monto de esos llamados, sin el más grande. */
  uyu: number
  /** Porcentaje de llamados con uno o dos oferentes en 36 meses, con su intervalo de 95 %. */
  pocos: number
  lo: number
  hi: number
  n: number
  /** Porcentaje de compras de 12 meses que ganó una empresa sin ventas en el rubro en los 24 previos. */
  nuevos: [number, number]
  /** Monto del llamado mediano. Dos valores cuando la fila junta rubros distintos. */
  mediano: [number, number]
  /** Días entre publicación y cierre, mediana. */
  dias?: [number, number]
  /** Porcentaje de llamados cerrados sin adjudicar. */
  sinAdjudicar?: [number, number]
  /** Una compra real del rubro con un solo oferente. */
  ejemplo?: string
}

/** Las tres condiciones se cumplen: 50 % o más con uno o dos oferentes, 18 % o más de ganadores nuevos, n ≥ 25. */
export const NICHOS_FIRMES: Nicho[] = [
  {
    codes: ['3.7.4.28'],
    name: { es: 'Otros mantenimientos de equipos', en: 'Other equipment maintenance' },
    detail: { es: 'Afilado, tableros eléctricos, limpieza de decantadores. OSE es el mayor comprador.', en: 'Sharpening, electrical panels, settling-tank cleaning. OSE is the largest buyer.' },
    llamados: 36, uyu: 98e6, pocos: 74, lo: 55, hi: 87, n: 27, nuevos: [40, 40], mediano: [241e3, 241e3], dias: [11, 11], sinAdjudicar: [13, 13], ejemplo: '1384793',
  },
  {
    codes: ['3.9.9.63'],
    name: { es: 'Eventos', en: 'Events' },
    detail: { es: 'Organización integral y recreación. Compran intendencias, facultades y organismos de educación.', en: 'Full event production and recreation. Buyers are departmental governments, university schools and education bodies.' },
    llamados: 12, uyu: 25e6, pocos: 69, lo: 52, hi: 81, n: 35, nuevos: [54, 54], mediano: [1.35e6, 1.35e6], dias: [17, 17], sinAdjudicar: [6, 6], ejemplo: '1339162',
  },
  {
    codes: ['3.9.1.4'],
    name: { es: 'Limpieza de colectores y barométrica', en: 'Sewer cleaning and septic pumping' },
    detail: { es: 'También tanques de agua y graseras. Compran OSE, la Armada y Colonia.', en: 'Water tanks and grease traps too. Buyers are OSE, the Navy and Colonia.' },
    llamados: 55, uyu: 49e6, pocos: 57, lo: 44, hi: 69, n: 58, nuevos: [18, 18], mediano: [368e3, 368e3], dias: [10, 10], sinAdjudicar: [19, 19], ejemplo: '1347194',
  },
  {
    codes: ['3.7.2.3'],
    name: { es: 'Instalaciones industriales', en: 'Industrial installations' },
    detail: { es: 'Quemadores, cañerías, aire central, redes de gases.', en: 'Burners, pipework, central air, gas networks.' },
    llamados: 45, uyu: 72e6, pocos: 56, lo: 45, hi: 67, n: 71, nuevos: [24, 24], mediano: [271e3, 271e3], dias: [12, 12], sinAdjudicar: [14, 14], ejemplo: '1374181',
  },
  {
    codes: ['2.2.2.3', '2.2.2.2', '2.7.9.1'],
    name: { es: 'Piedra, balasto y hormigón', en: 'Stone, ballast and concrete' },
    detail: { es: 'Mercado local: pesa la distancia. Compran Paysandú, Vialidad y OSE.', en: 'A local market: distance matters. Buyers are Paysandú, the roads authority and OSE.' },
    llamados: 58, uyu: 110e6, pocos: 56, lo: 45, hi: 67, n: 71, nuevos: [50, 56], mediano: [61e3, 6.9e6], dias: [6, 16], sinAdjudicar: [0, 7], ejemplo: '1384346',
  },
  {
    codes: ['3.10.1.1'],
    name: { es: 'Desarrollo de software', en: 'Software development' },
    detail: { es: 'Contratos grandes. Compran UTE, ANTEL, BPS y el Ministerio de Economía.', en: 'Large contracts. Buyers are UTE, ANTEL, BPS and the Ministry of Economy.' },
    llamados: 20, uyu: 331e6, pocos: 56, lo: 41, hi: 71, n: 39, nuevos: [31, 31], mediano: [3.3e6, 3.3e6], dias: [24, 24], sinAdjudicar: [16, 16], ejemplo: '1339279',
  },
  {
    codes: ['3.8.9.1'],
    name: { es: 'Cursos de capacitación', en: 'Training courses' },
    detail: { es: 'Compran UTE y UTEC.', en: 'Buyers are UTE and UTEC.' },
    llamados: 31, uyu: 17e6, pocos: 55, lo: 38, hi: 72, n: 29, nuevos: [40, 40], mediano: [230e3, 230e3], dias: [17, 17], sinAdjudicar: [27, 27],
  },
]

/** Les falta una de las tres condiciones. */
export const NICHOS_PARCIALES: Nicho[] = [
  {
    codes: ['3.7.3.24'],
    name: { es: 'Máquinas industriales', en: 'Industrial machines' },
    detail: { es: 'Hornos, lavadoras, calderas, marmitas. Los ganadores nuevos no llegan a 18 %.', en: 'Ovens, washers, boilers, cooking kettles. New winners fall short of 18%.' },
    llamados: 29, uyu: 16e6, pocos: 81, lo: 64, hi: 91, n: 31, nuevos: [16, 16], mediano: [237e3, 237e3], dias: [12, 12], sinAdjudicar: [36, 36], ejemplo: '1342142',
  },
  {
    codes: ['3.7.3.7'],
    name: { es: 'Grupos electrógenos', en: 'Power generators' },
    detail: { es: 'Dos empresas concentran 52 % del monto.', en: 'Two companies hold 52% of the amount.' },
    llamados: 23, uyu: 12e6, pocos: 68, lo: 49, hi: 82, n: 28, nuevos: [10, 10], mediano: [149e3, 149e3], dias: [13, 13], sinAdjudicar: [16, 16],
  },
  {
    codes: ['6.3.8.1'],
    name: { es: 'Obras sanitarias menores', en: 'Minor water and sewer works' },
    detail: { es: 'Redes de agua, conexiones, pozos. Casi todo es OSE. Hay más oferentes que en los siete de arriba.', en: 'Water mains, connections, wells. Almost all of it is OSE. There are more bidders than in the seven above.' },
    llamados: 30, uyu: 46e6, pocos: 45, lo: 28, hi: 62, n: 29, nuevos: [77, 77], mediano: [959e3, 959e3], dias: [12, 12], sinAdjudicar: [20, 20], ejemplo: '1335597',
  },
]

/** Menos de 25 llamados con oferentes: una pista, no una conclusión. */
export const NICHOS_CHICOS: Nicho[] = [
  {
    codes: ['3.5.9.18'],
    name: { es: 'Volquetas', en: 'Skips' },
    detail: { es: 'Alquiler y retiro.', en: 'Rental and collection.' },
    llamados: 10, uyu: 4e6, pocos: 94, lo: 74, hi: 99, n: 18, nuevos: [14, 14], mediano: [520e3, 520e3], ejemplo: '1342323',
  },
  {
    codes: ['3.7.3.28'],
    name: { es: 'Bombas y compresores', en: 'Pumps and compressors' },
    detail: { es: 'Reparación y mantenimiento. 27 % de los llamados cierra sin adjudicar.', en: 'Repair and maintenance. 27% of calls close without an award.' },
    llamados: 21, uyu: 11e6, pocos: 58, lo: 32, hi: 81, n: 12, nuevos: [29, 29], mediano: [270e3, 270e3],
  },
  {
    codes: ['3.4.5.1'],
    name: { es: 'Fletes', en: 'Freight' },
    detail: { es: 'Una empresa tiene 38 % del monto.', en: 'One company holds 38% of the amount.' },
    llamados: 47, uyu: 106e6, pocos: 57, lo: 37, hi: 74, n: 23, nuevos: [37, 37], mediano: [60e3, 60e3], ejemplo: '1254498',
  },
  {
    codes: ['3.7.2.4'],
    name: { es: 'Carpintería y aberturas', en: 'Carpentry, doors and windows' },
    detail: { es: 'Mantenimiento y reparación.', en: 'Maintenance and repair.' },
    llamados: 26, uyu: 23e6, pocos: 56, lo: 34, hi: 75, n: 18, nuevos: [38, 38], mediano: [219e3, 219e3],
  },
  {
    codes: ['2.12.3.1'],
    name: { es: 'Repuestos industriales', en: 'Industrial spare parts' },
    detail: { es: 'Motores, bombas sumergibles, actuadores.', en: 'Motors, submersible pumps, actuators.' },
    llamados: 50, uyu: 19e6, pocos: 55, lo: 28, hi: 79, n: 11, nuevos: [55, 55], mediano: [115e3, 115e3],
  },
]

/** Pocos oferentes y casi ningún ganador nuevo. Las dos muestras de menos de 25 llamados van al final. */
export const NICHOS_FALSOS: { name: Texto, detail: Texto, pocos: number, nuevos: number, n: number }[] = [
  {
    name: { es: 'Reparación de equipos médicos', en: 'Medical equipment repair' },
    detail: { es: 'Equipos médicos y quirúrgicos.', en: 'Medical and surgical equipment.' },
    pocos: 79, nuevos: 5, n: 72,
  },
  {
    name: { es: 'Soporte informático y licencias', en: 'IT support and licences' },
    detail: { es: 'El más grande: $ 2.704 millones por año. En 53 % de los llamados hubo un solo oferente.', en: 'The largest: $2,704 million a year. 53% of calls had a sole bidder.' },
    pocos: 77, nuevos: 8, n: 393,
  },
  {
    name: { es: 'Osteosíntesis y ortopedia', en: 'Bone fixation and orthopaedics' },
    detail: { es: 'Implantes y artículos de traumatología.', en: 'Implants and trauma supplies.' },
    pocos: 71, nuevos: 4, n: 552,
  },
  {
    name: { es: 'Repuestos para laboratorio', en: 'Laboratory spare parts' },
    detail: { es: 'Piezas para equipos ya instalados.', en: 'Parts for equipment already installed.' },
    pocos: 88, nuevos: 13, n: 24,
  },
  {
    name: { es: 'Gases industriales y medicinales', en: 'Industrial and medical gases' },
    detail: { es: 'Un proveedor tiene 56 % del monto.', en: 'One supplier holds 56% of the amount.' },
    pocos: 76, nuevos: 6, n: 17,
  },
]

/** Llamados con uno o dos oferentes por organismo, contra lo que daría su misma mezcla de rubros. */
export const ORGANISMOS: { id: string, name: string, pocos: number, esperado: number, n: number }[] = [
  { id: '65-1', name: 'ANTEL', pocos: 88, esperado: 32, n: 120 },
  { id: '88-1', name: 'Intendencia de Maldonado', pocos: 87, esperado: 39, n: 54 },
  { id: '85-1', name: 'Intendencia de Flores', pocos: 76, esperado: 31, n: 117 },
  { id: '66-1', name: 'OSE', pocos: 62, esperado: 40, n: 433 },
  { id: '5-5', name: 'DGI', pocos: 58, esperado: 45, n: 77 },
  { id: '28-1', name: 'BPS', pocos: 55, esperado: 45, n: 3422 },
]

/** Porcentaje de ofertas que ganan algo, según la antigüedad vendiéndole al Estado. */
export const CHANCES: { key: 'nueva' | 'corta' | 'media' | 'larga', todas: number, contraUna: number }[] = [
  { key: 'nueva', todas: 24, contraUna: 37 },
  { key: 'corta', todas: 30, contraUna: 40 },
  { key: 'media', todas: 33, contraUna: 53 },
  { key: 'larga', todas: 44, contraUna: 58 },
]

/** Gasto de 12 meses en los dos rubros de alimentos frescos medidos. */
export const ALIMENTOS = { carne: 290e6, frutas: 182e6 }

const ES = {
  kicker: 'Investigación propia · Mercado',
  title: 'Con un solo oferente, el Estado paga 26 % más por el mismo artículo',
  dek: 'La comparación es contra compras con seis oferentes o más. En una de cada tres compras competitivas ofertan una o dos empresas. Buscamos los rubros donde eso pasa y donde, además, ganan empresas nuevas. Siete cumplen las tres condiciones que pusimos.',
  chips: ['17.530 compras medidas', '7 rubros abiertos', '3 que parecen nicho y no lo son'],
  fileScope: 'Compras competitivas con oferentes publicados',
  fileOrg: '245 organismos medibles',
  filePeriod: '25/12/2023 – 25/12/2026',

  precioTitle: 'Cuantos menos ofertan, más caro sale',
  precioDek: 'Cuánto más paga el Estado que cuando ofertan seis empresas o más. La cuenta compara precios del mismo artículo. Descuenta lo que explican el organismo, el año y la cantidad comprada.',
  precioChart: 'Diferencia de precio según la cantidad de oferentes',
  precioRows: { uno: 'Un oferente', dos: 'Dos oferentes', tres: 'Tres oferentes', cuatro: 'Cuatro o cinco' },
  precioMeta: 'Base: compras con seis oferentes o más. Son 28.105 renglones en pesos, a valores constantes. Fuente: adjudicaciones OCDS y fichas de Compras Estatales.',
  precioColRow: 'Oferentes',
  precioColPct: 'Diferencia',
  precioColCi: 'Intervalo de 95 %',
  precioNote: [
    'La diferencia baja en cada escalón. Con un oferente es de 25,9 %. Con cuatro o cinco es de 9 %.',
    'Es una asociación. No prueba que la falta de oferentes sea la causa del precio.',
  ],
  tiles: { uno: 'de las compras competitivas tuvo un solo oferente', unoSub: 'Sobre 17.530 compras en 36 meses', dos: 'tuvo uno o dos oferentes', dosSub: 'La mediana es de cuatro' },

  firmesTitle: 'Siete rubros con pocos oferentes y puerta abierta',
  firmesDek: 'Cada rubro cumple tres condiciones. Al menos la mitad de sus llamados tuvo uno o dos oferentes. Al menos 18 % de las compras del último año las ganó una empresa nueva en el rubro. La muestra tiene 25 llamados o más. En cinco de los siete, el intervalo baja de la mitad. En todos queda arriba del 34,4 % general.',
  parcialTitle: 'Señal parcial: falta una condición',
  chicosTitle: 'Muestra chica: una pista, no una conclusión',
  colRubro: 'Rubro',
  colLlamados: 'Llamados en 12 meses',
  colMonto: 'Monto',
  colPocos: 'Con uno o dos oferentes',
  colNuevos: 'Ganadores nuevos',
  colMediano: 'Llamado mediano',
  colDias: 'Días para ofertar',
  colSinAdj: 'Sin adjudicar',
  ciWord: 'IC 95 %: {lo} a {hi} · {n} medidos',
  rango: '{a} a {b}',
  hasta: 'a',
  ejemplo: 'Ejemplo con un oferente',
  tablaNote: 'Los llamados y el monto son de los últimos 12 meses. El monto está en pesos de diciembre de 2026, sin IVA, y descuenta el llamado más grande de cada rubro. Así un solo contrato no infla el mercado. La columna de oferentes usa 36 meses y cuenta sólo los llamados con oferentes publicados. Por eso puede medir menos llamados que los del último año. «Ganadores nuevos» son empresas sin ventas en ese rubro durante los 24 meses previos. Los días van de la publicación al cierre, en mediana.',

  falsosTitle: 'Rubros que parecen nicho y no lo son',
  falsosDek: 'Tienen pocos oferentes y casi nadie nuevo gana. Una explicación probable es que el comprador esté atado a una marca, a una habilitación o a un equipo instalado. El registro no publica esa causa.',
  falsosNote: 'Repuestos para laboratorio y gases tienen menos de 25 llamados medidos. Son una pista, no una conclusión. En el otro extremo hay rubros ya disputados. En espacios verdes, vigilancia y mantenimiento de edificios, entre 20 % y 27 % de los llamados tuvo uno o dos oferentes.',

  sobreTitle: 'Dónde aparece el sobreprecio y dónde engaña',
  sobre: [
    { h: 'Alimentos frescos: aparece', p: 'Comparamos contra el precio mediano del mismo trimestre. La carne cuesta entre 40 % y 50 % más con uno o dos oferentes que con seis o más. En frutas y verduras la diferencia va de 18 % a 30 %. La base es chica: 11 compras de carne y 10 de frutas y verduras con pocos oferentes.' },
    { h: 'Sillas de ruedas: engaña', p: 'El artículo muestra una diferencia de 89 %. La descartamos. La mediana pagada con pocos oferentes es de $ 186.000. Una silla común cuesta entre $ 6.000 y $ 21.000 en MercadoLibre, según una búsqueda del 25 de diciembre de 2026. Son productos distintos con el mismo código.' },
    { h: 'Servicios: no se puede medir', p: 'El precio unitario de un servicio suele ser el contrato entero. Para los rubros de servicios de esta página la prueba es la falta de oferentes. Ninguno lleva una cifra de sobreprecio.' },
  ],
  carneLabel: 'gastó el Estado en carne',
  frutasLabel: 'gastó en frutas y verduras',
  alimentosSub: 'Últimos 12 meses, pesos de diciembre de 2026',

  orgTitle: 'A qué organismos les ofertan menos empresas',
  orgDek: 'La columna «esperado» dice cuánto daría la misma mezcla de rubros en el promedio del Estado. Cuando el dato real es mayor, la mezcla de rubros no lo explica.',
  colOrg: 'Organismo',
  colEsperado: 'Esperado',
  colMedidos: 'Llamados medidos',
  orgNote: 'ANTEL publica con adjudicatario una parte mínima de sus compras. Su dato vale para lo publicado. La Intendencia de Montevideo queda afuera porque su ficha lista ganadores y no oferentes.',

  chanceTitle: 'Qué chance tiene una empresa que recién empieza',
  chanceDek: 'Porcentaje de ofertas que ganan algo, según los años que la empresa lleva vendiéndole al Estado.',
  chanceRows: { nueva: 'Sin ventas previas', corta: '1 a 2 años', media: '3 a 9 años', larga: '10 años o más' },
  colAntig: 'Antigüedad',
  colTodas: 'En cualquier llamado',
  colContraUna: 'Contra un solo rival',
  chanceKicker: 'Lo que cambia el resultado',
  chanceFinding: 'Una empresa sin ventas previas gana algo en 24 % de los llamados adjudicados en que oferta. Contra un solo rival, gana en 37 %.',
  chanceNote: 'La primera fila reúne 3.885 ofertas. Incluye a las empresas cuya primera venta es del mismo año del llamado.',

  usoTitle: 'Cómo usar estos datos',
  uso: [
    { h: 'Empezá por un rubro que ya hacés', p: 'Desarrollo de software y eventos piden más espalda. Su llamado mediano ronda $ 3,3 millones y $ 1,4 millones.' },
    { h: 'Prepará los papeles antes', p: 'Entre la publicación y el cierre pasan de 6 a 24 días en mediana, según el rubro. Tené activo el registro en RUPE antes de que salga el llamado.' },
    { h: 'Mirá los llamados que fracasan', p: 'Cerca de 10 % de 44.894 llamados cerró sin adjudicar. Leímos la causa oficial de 138, en doce rubros. Quedaron desiertos 36. En 14 se rechazaron todas las ofertas. Otros 88 quedaron sin efecto.' },
    { h: 'Leé tres pliegos del rubro antes de decidir', p: 'Los datos no dicen por qué faltan oferentes. Puede ser un pago lento, una garantía alta o un requisito que deja a todos afuera.' },
  ],
  usoLlamados: 'Ver llamados abiertos',
  usoProductos: 'Buscar un artículo',
  usoCompetencia: 'Competencia por organismo',
  usoServicios: 'Servicios de alertas comparados',

  metodoTitle: 'Qué mide y qué deja afuera',
  metodo: [
    'La base son 317.950 registros de adjudicación del 25 de diciembre de 2023 al 25 de diciembre de 2026.',
    'La cantidad de oferentes sale del bloque «Proveedores participantes» de la ficha oficial. Cubre 17.530 concursos de precios, licitaciones abreviadas y licitaciones públicas. No hay oferentes publicados para las compras directas.',
    'La diferencia de precio sale de una regresión con efectos fijos de artículo y unidad, de organismo y de año. Usa sólo artículos con ocho precios o más. Descarta los artículos cuyos precios centrales se separan más del doble. Descarta también los precios que se apartan más de cinco veces de la mediana.',
    'Comprobamos en la ficha oficial 20 compras con un solo oferente. Coincidieron las 20.',
    'La cantidad de oferentes es por llamado y no por artículo. Un llamado con cinco oferentes puede tener renglones con uno solo.',
    'El 52 % del monto adjudicado no trae código de artículo y queda afuera. Casi todo es de ANCAP, OSE, la Intendencia de Montevideo y los puertos.',
    'Del monto con código, 57 % se compró con un llamado publicado. El resto no estuvo abierto a cualquiera.',
    'Otra investigación del sitio publica 19,5 % de compras con un solo oferente. Midió 4.372 compras de 2025 y 2026. Esta mide 17.530 compras de tres años y da 16,8 %.',
  ],
  metodoAside: 'Lo que queda afuera',
  metodoTiles: { sinCodigo: 'del monto adjudicado no trae código de artículo', publicado: 'del monto con código se compró con un llamado publicado' },

  srcTitle: 'Fuentes',
  srcOficial: 'Datos oficiales',
  srcSitio: 'En este sitio',
  srcDatos: 'Datos abiertos de Compras Estatales (OCDS)',
  srcFichas: 'Fichas de compra, bloque «Proveedores participantes»',
  srcCatalogo: 'Cómo está medida la competencia por organismo',
  srcCompetencia: 'El llamado parecía competitivo',
  leakFacts: [
    'Con un solo oferente, el Estado paga 25,9 % más por el mismo artículo que con seis o más.',
    'De 17.530 compras competitivas, 16,8 % tuvo un solo oferente y 34,4 % tuvo uno o dos.',
    'Fuente: adjudicaciones OCDS y bloque «Proveedores participantes» de comprasestatales.gub.uy.',
  ],
}

const EN: typeof ES = {
  kicker: 'Own investigation · Market',
  title: 'With a sole bidder, the State pays 26% more for the same item',
  dek: 'The comparison is against purchases with six or more bidders. In one of every three competitive purchases, only one or two companies bid. We looked for categories where that happens and where new companies also win. Seven meet the three conditions we set.',
  chips: ['17,530 purchases measured', '7 open categories', '3 that look like a niche and are not'],
  fileScope: 'Competitive purchases with published bidders',
  fileOrg: '245 measurable public bodies',
  filePeriod: '2023-12-25 – 2026-12-25',

  precioTitle: 'The fewer the bidders, the higher the price',
  precioDek: 'How much more the State pays than when six or more companies bid. It compares prices of the same item. It discounts what the public body, the year and the quantity explain.',
  precioChart: 'Price difference by number of bidders',
  precioRows: { uno: 'One bidder', dos: 'Two bidders', tres: 'Three bidders', cuatro: 'Four or five' },
  precioMeta: 'Baseline: purchases with six or more bidders. 28,105 line items in pesos, at constant prices. Source: OCDS awards and Compras Estatales records.',
  precioColRow: 'Bidders',
  precioColPct: 'Difference',
  precioColCi: '95% interval',
  precioNote: [
    'The difference falls at every step. With one bidder it is 25.9%. With four or five it is 9%.',
    'This is an association. It does not prove that the lack of bidders causes the price.',
  ],
  tiles: { uno: 'of competitive purchases had a sole bidder', unoSub: 'Out of 17,530 purchases in 36 months', dos: 'had one or two bidders', dosSub: 'The median is four' },

  firmesTitle: 'Seven categories with few bidders and an open door',
  firmesDek: 'Each category meets three conditions. At least half of its calls had one or two bidders. At least 18% of last year\'s purchases went to a company new to the category. The sample has 25 calls or more. In five of the seven, the interval drops below half. In all of them it stays above the overall 34.4%.',
  parcialTitle: 'Partial signal: one condition is missing',
  chicosTitle: 'Small sample: a lead, not a conclusion',
  colRubro: 'Category',
  colLlamados: 'Calls in 12 months',
  colMonto: 'Amount',
  colPocos: 'With one or two bidders',
  colNuevos: 'New winners',
  colMediano: 'Median call',
  colDias: 'Days to bid',
  colSinAdj: 'Not awarded',
  ciWord: '95% CI: {lo} to {hi} · {n} measured',
  rango: '{a} to {b}',
  hasta: 'to',
  ejemplo: 'Example with one bidder',
  tablaNote: 'Calls and amount cover the last 12 months. The amount is in December 2026 pesos, excluding VAT, and leaves out the largest call in each category. That way a single contract does not inflate the market. The bidders column uses 36 months and counts only calls with published bidders. That is why it can measure fewer calls than those of the last year. "New winners" are companies with no sales in that category in the previous 24 months. Days run from publication to closing, as a median.',

  falsosTitle: 'Categories that look like a niche and are not',
  falsosDek: 'They have few bidders and almost nobody new wins. A likely explanation is that the buyer is tied to a brand, a licence or installed equipment. The record does not publish that cause.',
  falsosNote: 'Laboratory spare parts and gases have fewer than 25 calls measured. They are a lead, not a conclusion. At the other end are categories already contested. In green spaces, security and building maintenance, between 20% and 27% of calls had one or two bidders.',

  sobreTitle: 'Where overpricing shows up and where it misleads',
  sobre: [
    { h: 'Fresh food: it shows up', p: 'We compared against the median price of the same quarter. Meat costs between 40% and 50% more with one or two bidders than with six or more. For fruit and vegetables the difference runs from 18% to 30%. The base is small: 11 meat purchases and 10 fruit and vegetable purchases with few bidders.' },
    { h: 'Wheelchairs: it misleads', p: 'The item shows a difference of 89%. We discarded it. The median paid with few bidders is $186,000 pesos. An ordinary chair costs between $6,000 and $21,000 pesos on MercadoLibre, in a search made on 25 December 2026. They are different products under the same code.' },
    { h: 'Services: it cannot be measured', p: 'The unit price of a service is often the whole contract. For the service categories on this page, the evidence is the lack of bidders. None of them carries an overpricing figure.' },
  ],
  carneLabel: 'spent by the State on meat',
  frutasLabel: 'spent on fruit and vegetables',
  alimentosSub: 'Last 12 months, December 2026 pesos',

  orgTitle: 'Which public bodies draw fewer bidders',
  orgDek: 'The "expected" column shows what the same mix of categories would give at the State average. When the real figure is higher, the mix of categories does not explain it.',
  colOrg: 'Public body',
  colEsperado: 'Expected',
  colMedidos: 'Calls measured',
  orgNote: 'ANTEL publishes the winner for a very small share of its purchases. Its figure holds for what is published. The Montevideo departmental government is left out because its records list winners and not bidders.',

  chanceTitle: 'What chance a newcomer has',
  chanceDek: 'Share of bids that win something, by how many years the company has been selling to the State.',
  chanceRows: { nueva: 'No previous sales', corta: '1 to 2 years', media: '3 to 9 years', larga: '10 years or more' },
  colAntig: 'Time selling',
  colTodas: 'In any call',
  colContraUna: 'Against one rival',
  chanceKicker: 'What changes the result',
  chanceFinding: 'A company with no previous sales wins something in 24% of the awarded calls it bids on. Against a single rival, it wins in 37%.',
  chanceNote: 'The first row covers 3,885 bids. It includes companies whose first sale is from the same year as the call.',

  usoTitle: 'How to use this data',
  uso: [
    { h: 'Start with something you already do', p: 'Software development and events need deeper pockets. Their median calls are about $3.3 million and $1.4 million pesos.' },
    { h: 'Get the paperwork ready first', p: 'The median time between publication and closing runs from 6 to 24 days, depending on the category. Have your RUPE registration active before the call comes out.' },
    { h: 'Look at the calls that fail', p: 'About 10% of 44,894 calls closed without an award. We read the official cause of 138, in twelve categories. No bids came in for 36. All bids were rejected in 14. Another 88 were cancelled.' },
    { h: 'Read three tender documents before deciding', p: 'The data does not say why bidders are missing. It may be slow payment, a high guarantee or a requirement that shuts everyone out.' },
  ],
  usoLlamados: 'See open calls',
  usoProductos: 'Search for an item',
  usoCompetencia: 'Competition by public body',
  usoServicios: 'Tender-alert services compared',

  metodoTitle: 'What it measures and what it leaves out',
  metodo: [
    'The base is 317,950 award records from 2023-12-25 to 2026-12-25.',
    'The number of bidders comes from the "Proveedores participantes" block of the official record. It covers 17,530 price competitions, abbreviated tenders and public tenders. No bidders are published for direct purchases.',
    'The price difference comes from a regression with fixed effects for item and unit, public body and year. It uses only items with eight or more prices. It drops items whose central prices are more than double apart. It also drops prices more than five times away from the median.',
    'We checked 20 sole-bidder purchases against the official record. All 20 matched.',
    'The number of bidders is per call and not per item. A call with five bidders can have line items with only one.',
    '52% of the awarded amount carries no item code and is left out. Almost all of it belongs to ANCAP, OSE, the Montevideo departmental government and the ports.',
    'Of the amount with a code, 57% was bought through a published call. The rest was not open to everyone.',
    'Another investigation on this site publishes 19.5% of purchases with a sole bidder. It measured 4,372 purchases from 2025 and 2026. This one measures 17,530 purchases over three years and gives 16.8%.',
  ],
  metodoAside: 'What is left out',
  metodoTiles: { sinCodigo: 'of the awarded amount carries no item code', publicado: 'of the amount with a code was bought through a published call' },

  srcTitle: 'Sources',
  srcOficial: 'Official data',
  srcSitio: 'On this site',
  srcDatos: 'Compras Estatales open data (OCDS)',
  srcFichas: 'Purchase records, "Proveedores participantes" block',
  srcCatalogo: 'How competition by public body is measured',
  srcCompetencia: 'The tender looked competitive',
  leakFacts: [
    'With a sole bidder, the State pays 25.9% more for the same item than with six or more.',
    'Of 17,530 competitive purchases, 16.8% had a sole bidder and 34.4% had one or two.',
    'Source: OCDS awards and the "Proveedores participantes" block on comprasestatales.gub.uy.',
  ],
}

export function nichosContent(locale: string) {
  return locale === 'en' ? EN : ES
}
