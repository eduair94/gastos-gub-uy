/**
 * Investigaciones · Con la tuya, contribuyente — datos y contenido.
 *
 * Fuente: Compras Estatales (OCDS), réplica en la base del sitio. Los métodos de compra
 * fueron verificados a mano en el portal oficial (ficha por ficha). Es un dataset de
 * INVESTIGACIÓN — una foto verificada a una fecha, no una vista en vivo; por eso vive como
 * módulo estático y cada dato enlaza a su fuente para re-chequear.
 *
 * Sobre los montos: los totales crudos del organismo están inflados por unos pocos registros
 * con cantidades corruptas (ver DESIGN.md, "3 records = 86%"). Aquí se usa el total ajustado
 * por plausibilidad y, para los rubros, se lidera con CANTIDAD DE LÍNEAS (exacta); el gasto
 * por rubro se marca como aproximado.
 */

export interface CortesiaContract { date: string, ocid: string, idc: string, sup: string, qty: number, unit: number, tot: number }
export interface RubroMap { code: string, key: string, dgc: number, cat: 'competitivo' | 'lockin' | 'hospitalidad', verif: string, id: string }
export interface DgcSupplier { name: string, spend: number, awards: number }

export const CORTESIA_CONTRACTS: CortesiaContract[] = [{"date":"2021-08-31","ocid":"ocds-yfs5dr-888124","idc":"888124","sup":"VIDEST S A","qty":12,"unit":88798,"tot":1065574},{"date":"2021-09-09","ocid":"ocds-yfs5dr-893881","idc":"893881","sup":"CODIGO DE BARRAS SRL","qty":12,"unit":211749,"tot":2540984},{"date":"2021-09-10","ocid":"ocds-yfs5dr-888481","idc":"888481","sup":"HERNANDEZ RODALES MARIA GIMENA","qty":12,"unit":70833,"tot":850000},{"date":"2022-01-12","ocid":"ocds-yfs5dr-924591","idc":"924591","sup":"COSTA MARTINEZ EVER MARCELO","qty":1,"unit":30000,"tot":30000},{"date":"2022-02-17","ocid":"ocds-yfs5dr-927561","idc":"927561","sup":"COSTA MARTINEZ EVER MARCELO","qty":12,"unit":73333,"tot":880000},{"date":"2022-03-15","ocid":"ocds-yfs5dr-931843","idc":"931843","sup":"COSTA MARTINEZ EVER MARCELO","qty":12,"unit":37500,"tot":450000},{"date":"2022-03-18","ocid":"ocds-yfs5dr-899479","idc":"899479","sup":"NIFELAR S A","qty":12,"unit":61475,"tot":737705},{"date":"2022-04-21","ocid":"ocds-yfs5dr-930765","idc":"930765","sup":"ALEMAN GARCIA FATIMA NOEMI","qty":12,"unit":47814,"tot":573770},{"date":"2022-06-24","ocid":"ocds-yfs5dr-954897","idc":"954897","sup":"ALEMAN GARCIA FATIMA NOEMI","qty":1,"unit":35246,"tot":35246},{"date":"2022-07-14","ocid":"ocds-yfs5dr-954898","idc":"954898","sup":"ALEMAN GARCIA FATIMA NOEMI","qty":1,"unit":35246,"tot":35246},{"date":"2023-03-09","ocid":"ocds-yfs5dr-993991","idc":"993991","sup":"NIFELAR S A","qty":13,"unit":56747,"tot":737705},{"date":"2023-04-11","ocid":"ocds-yfs5dr-972066","idc":"972066","sup":"CAFE DEL CENTRO SRL","qty":36,"unit":16697,"tot":601093},{"date":"2023-06-29","ocid":"ocds-yfs5dr-1039251","idc":"1039251","sup":"RODRIGUEZ CARDOZO MATIAS GERMAN","qty":36,"unit":81967,"tot":2950820},{"date":"2023-06-29","ocid":"ocds-yfs5dr-1050203","idc":"1050203","sup":"NAVES CRAMER CATALINA ALEJANDRA","qty":36,"unit":47814,"tot":1721311},{"date":"2023-07-19","ocid":"ocds-yfs5dr-1021823","idc":"1021823","sup":"TRIBINO BRUM CARLOS ROBERTO","qty":12,"unit":37568,"tot":450820},{"date":"2023-07-20","ocid":"ocds-yfs5dr-984499","idc":"984499","sup":"CODIGO DE BARRAS SRL","qty":12,"unit":211749,"tot":2540984},{"date":"2023-07-28","ocid":"ocds-yfs5dr-1049284","idc":"1049284","sup":"EULA BENTANCUR ANDRES ALEJANDRO","qty":36,"unit":8333,"tot":300000},{"date":"2023-07-31","ocid":"ocds-yfs5dr-1021083","idc":"1021083","sup":"MENDEZ MARTINEZ MARIA CRISTINA","qty":36,"unit":58333,"tot":2100000},{"date":"2023-07-31","ocid":"ocds-yfs5dr-1026839","idc":"1026839","sup":"ANZORENA CARRANCIO JORGE ENRIQUE","qty":12,"unit":27322,"tot":327869},{"date":"2023-07-31","ocid":"ocds-yfs5dr-1026613","idc":"1026613","sup":"NAVES CRAMER CATALINA ALEJANDRA","qty":12,"unit":51230,"tot":614754},{"date":"2023-08-09","ocid":"ocds-yfs5dr-984496","idc":"984496","sup":"ALEMAN GARCIA FATIMA NOEMI","qty":12,"unit":47814,"tot":573771},{"date":"2023-11-14","ocid":"ocds-yfs5dr-1024135","idc":"1024135","sup":"VIDEST S A","qty":12,"unit":26639,"tot":319672},{"date":"2023-11-29","ocid":"ocds-yfs5dr-1083532","idc":"1083532","sup":"NAVES CRAMER CATALINA ALEJANDRA","qty":12,"unit":58060,"tot":696721},{"date":"2023-12-19","ocid":"ocds-yfs5dr-1099250","idc":"1099250","sup":"VIDEST S A","qty":2,"unit":61475,"tot":122951},{"date":"2023-12-28","ocid":"ocds-yfs5dr-1103368","idc":"1103368","sup":"NAVES CRAMER CATALINA ALEJANDRA","qty":1,"unit":32787,"tot":32787},{"date":"2023-12-28","ocid":"ocds-yfs5dr-1103295","idc":"1103295","sup":"EULA BENTANCUR ANDRES ALEJANDRO","qty":1,"unit":11000,"tot":11000},{"date":"2023-12-28","ocid":"ocds-yfs5dr-1103242","idc":"1103242","sup":"HERNANDEZ RODALES MARIA GIMENA","qty":1,"unit":19080,"tot":19080},{"date":"2024-01-08","ocid":"ocds-yfs5dr-1102936","idc":"1102936","sup":"PASWIR  S.A","qty":1,"unit":28689,"tot":28689},{"date":"2024-01-08","ocid":"ocds-yfs5dr-1102912","idc":"1102912","sup":"ANZORENA CARRANCIO JORGE ENRIQUE","qty":1,"unit":12295,"tot":12295},{"date":"2024-01-23","ocid":"ocds-yfs5dr-1083551","idc":"1083551","sup":"CARDOSO RODRIGUEZ MATIAS SANTIAGO","qty":36,"unit":45833,"tot":1650000},{"date":"2024-04-01","ocid":"ocds-yfs5dr-1115465","idc":"1115465","sup":"RAMIREZ DEVICENTI NATALIA SOLEDAD","qty":12,"unit":54645,"tot":655738},{"date":"2024-04-18","ocid":"ocds-yfs5dr-1124657","idc":"1124657","sup":"CODIGO DE BARRAS SRL","qty":4,"unit":211749,"tot":846994},{"date":"2024-04-29","ocid":"ocds-yfs5dr-1114853","idc":"1114853","sup":"CODIGO DE BARRAS SRL","qty":12,"unit":211749,"tot":2540984},{"date":"2024-05-23","ocid":"ocds-yfs5dr-1114854","idc":"1114854","sup":"NIFELAR S A","qty":12,"unit":61475,"tot":737705},{"date":"2024-05-23","ocid":"ocds-yfs5dr-1109288","idc":"1109288","sup":"DURANTE MONTES DE OCA ALEJANDRO MANUEL","qty":12,"unit":68306,"tot":819672},{"date":"2024-05-29","ocid":"ocds-yfs5dr-1102891","idc":"1102891","sup":"ANZORENA CARRANCIO JORGE ENRIQUE","qty":1,"unit":28689,"tot":28689},{"date":"2024-09-10","ocid":"ocds-yfs5dr-1162260","idc":"1162260","sup":"GONZALEZ VIGLIANTE GERMAN CONO","qty":36,"unit":115437,"tot":4155738},{"date":"2024-10-14","ocid":"ocds-yfs5dr-1164929","idc":"1164929","sup":"HERNANDEZ KUSTER SARA LILIAN","qty":48,"unit":29167,"tot":1400000},{"date":"2024-11-06","ocid":"ocds-yfs5dr-1181116","idc":"1181116","sup":"NAVES CRAMER CATALINA ALEJANDRA","qty":12,"unit":58060,"tot":696721},{"date":"2024-11-15","ocid":"ocds-yfs5dr-1181111","idc":"1181111","sup":"DEL CAMPO MARTINEZ ESTEBAN FABIAN","qty":12,"unit":58333,"tot":700000},{"date":"2024-12-27","ocid":"ocds-yfs5dr-1206985","idc":"1206985","sup":"RAMIREZ DEVICENTI NATALIA SOLEDAD","qty":12,"unit":54645,"tot":655738},{"date":"2024-12-27","ocid":"ocds-yfs5dr-1206784","idc":"1206784","sup":"NIFELAR S A","qty":12,"unit":61475,"tot":737705},{"date":"2025-01-10","ocid":"ocds-yfs5dr-1208456","idc":"1208456","sup":"ANZORENA CARRANCIO JORGE ENRIQUE","qty":1,"unit":32459,"tot":32459},{"date":"2025-01-10","ocid":"ocds-yfs5dr-1206977","idc":"1206977","sup":"RODRIGUEZ CARDOZO MATIAS GERMAN","qty":1,"unit":122951,"tot":122951},{"date":"2025-01-13","ocid":"ocds-yfs5dr-1205251","idc":"1205251","sup":"ANZORENA CARRANCIO JORGE ENRIQUE","qty":1,"unit":24590,"tot":24590},{"date":"2025-01-13","ocid":"ocds-yfs5dr-1206978","idc":"1206978","sup":"CARDOSO RODRIGUEZ MATIAS SANTIAGO","qty":1,"unit":32000,"tot":32000},{"date":"2025-04-15","ocid":"ocds-yfs5dr-1219789","idc":"1219789","sup":"HERNANDEZ KUSTER SARA LILIAN","qty":36,"unit":68306,"tot":2459016},{"date":"2025-05-06","ocid":"ocds-yfs5dr-1219789","idc":"1219789","sup":"HERNANDEZ KUSTER SARA LILIAN","qty":36,"unit":68306,"tot":2527322},{"date":"2025-05-06","ocid":"ocds-yfs5dr-1219789","idc":"1219789","sup":"NAVES CRAMER CATALINA ALEJANDRA","qty":0,"unit":68306,"tot":2527322},{"date":"2025-05-19","ocid":"ocds-yfs5dr-1225693","idc":"1225693","sup":"COSTA MARTINEZ EVER MARCELO","qty":36,"unit":27322,"tot":983607},{"date":"2025-06-05","ocid":"ocds-yfs5dr-1220218","idc":"1220218","sup":"COSTA MARTINEZ EVER MARCELO","qty":12,"unit":60109,"tot":721311},{"date":"2025-06-20","ocid":"ocds-yfs5dr-1237511","idc":"1237511","sup":"GONZALEZ VIGLIANTE GERMAN CONO","qty":36,"unit":21630,"tot":778689},{"date":"2025-09-29","ocid":"ocds-yfs5dr-1281229","idc":"1281229","sup":"DE LOS SANTOS COLMAN JUAN CARLOS","qty":18,"unit":45833,"tot":824994},{"date":"2025-11-06","ocid":"ocds-yfs5dr-1286230","idc":"1286230","sup":"DE LOS SANTOS COLMAN JUAN CARLOS","qty":10,"unit":30000,"tot":300000},{"date":"2025-11-18","ocid":"ocds-yfs5dr-1290627","idc":"1290627","sup":"NIFELAR S A","qty":12,"unit":68306,"tot":819672},{"date":"2025-12-29","ocid":"ocds-yfs5dr-1303626","idc":"1303626","sup":"DE LOS SANTOS COLMAN JUAN CARLOS","qty":1,"unit":20000,"tot":20000},{"date":"2026-03-09","ocid":"ocds-yfs5dr-1290691","idc":"1290691","sup":"RAMIREZ DEVICENTI NATALIA SOLEDAD","qty":12,"unit":57377,"tot":688525},{"date":"2026-05-20","ocid":"ocds-yfs5dr-1341660","idc":"1341660","sup":"DI MATTIA TROPIANO PABLO HUMBERTO","qty":5,"unit":23411,"tot":117055},{"date":"2026-05-25","ocid":"ocds-yfs5dr-1307206","idc":"1307206","sup":"NAVES CRAMER CATALINA ALEJANDRA","qty":36,"unit":141667,"tot":5100000},{"date":"2026-05-25","ocid":"ocds-yfs5dr-1307284","idc":"1307284","sup":"HERNANDEZ KUSTER SARA LILIAN","qty":36,"unit":87500,"tot":3150000},{"date":"2026-06-17","ocid":"ocds-yfs5dr-1326091","idc":"1326091","sup":"MENDEZ MARTINEZ MARIA CRISTINA","qty":36,"unit":50205,"tot":1807377},{"date":"2026-06-17","ocid":"ocds-yfs5dr-1306730","idc":"1306730","sup":"GONZALEZ VIGLIANTE GERMAN CONO","qty":24,"unit":64891,"tot":1557377},{"date":"2026-07-03","ocid":"ocds-yfs5dr-1333220","idc":"1333220","sup":"NAVES CRAMER CATALINA ALEJANDRA","qty":36,"unit":64549,"tot":2323771},{"date":"2026-07-23","ocid":"ocds-yfs5dr-1320169","idc":"1320169","sup":"TRIBINO BRUM CARLOS ROBERTO","qty":36,"unit":52500,"tot":1890000},{"date":"2026-08-18","ocid":"ocds-yfs5dr-1313227","idc":"1313227","sup":"NAVES CRAMER CATALINA ALEJANDRA","qty":36,"unit":50205,"tot":1807377},{"date":"2026-09-01","ocid":"ocds-yfs5dr-1359837","idc":"1359837","sup":"JAJULIN MORGANTI LUIS DANIEL","qty":36,"unit":102459,"tot":3688525},{"date":"2026-09-11","ocid":"ocds-yfs5dr-1333968","idc":"1333968","sup":"DE LOS SANTOS COLMAN JUAN CARLOS","qty":36,"unit":35000,"tot":1260000},{"date":"2026-09-15","ocid":"ocds-yfs5dr-1344437","idc":"1344437","sup":"RODRIGUEZ CARDOZO MATIAS GERMAN","qty":36,"unit":100410,"tot":3614754},{"date":"2026-10-06","ocid":"ocds-yfs5dr-1336837","idc":"1336837","sup":"DI MATTIA TROPIANO PABLO HUMBERTO","qty":36,"unit":61250,"tot":2205000},{"date":"2026-11-16","ocid":"ocds-yfs5dr-1381585","idc":"1381585","sup":"NIFELAR S A","qty":12,"unit":71038,"tot":852459}]

export const VERIFIED_METHODS: Record<string, string> = {"893881":"Compra por Excepción 42/2021","984499":"Compra por Excepción 49/2022","1021083":"Compra por Excepción 19/2023","1039251":"Compra por Excepción 33/2023","1050203":"Compra por Excepción 51/2023","1103295":"Compra por Excepción 48/2023","1114853":"Compra por Excepción 7/2024","1162260":"Compra por Excepción 35/2024","1164929":"Compra por Excepción 40/2024","1307206":"Compra por Excepción 51/2025"}

/**
 * Medido el 24-12-2026 sobre las 70 líneas de arriba. El total cuenta una sola vez la compra 1219789, que el
 * registro publica tres veces: una adjudicación, su ajuste y una línea con cantidad cero.
 */
export const CORTESIA_STATS = { totalUYU: 74168040, medianUnit: 54645 }

export const RUBROS_MAP: RubroMap[] = [{"code":"42828","key":"repuestos","dgc":118249816,"cat":"lockin","verif":"Excepción 18/2026 · Art. 33.3","id":"1321272"},{"code":"14953","key":"desayuno","dgc":82507672,"cat":"hospitalidad","verif":"Excepción 35/2020 · Art. 33.3","id":"821353"},{"code":"79764","key":"cortesia","dgc":58849923,"cat":"hospitalidad","verif":"Excepción · Art. 33.3","id":"1307206"},{"code":"73208","key":"atm","dgc":51789129,"cat":"competitivo","verif":"Lic. Pública 7/2022","id":"944593"},{"code":"66364","key":"fichas","dgc":20283606,"cat":"competitivo","verif":"Lic. Pública 110226/2011","id":"288163"},{"code":"25350","key":"caja","dgc":10940559,"cat":"competitivo","verif":"Lic. Abreviada 28/2017","id":"853705"},{"code":"64547","key":"camaras","dgc":3307200,"cat":"competitivo","verif":"Lic. Abreviada 25/2024","id":"1259480"},{"code":"76541","key":"mantatm","dgc":2942876,"cat":"lockin","verif":"Excepción 26/2025 · Art. 33.3","id":"1257241"}]

/**
 * Casinos, medido el 24-12-2026 y repetido por tests/unit/casinos.verify.ts.
 *
 * El monto va desde 2015. Antes, el feed carga muchas compras del organismo con el precio global en el
 * precio unitario, y no todas están corregidas. Las renovaciones de alquiler que repiten el contrato
 * entero cuentan 12 meses (src/jobs/lib/hand-read-totals.ts).
 */
export const DGC_STATS = { awards: 6853, awardsSince2015: 3909, spendSince2015: 19372334822, leases: 55, leaseSpend: 13646632964, calls: 2966, rubros: 1562 }

/** El método se publica en el llamado y no en la adjudicación. Cuenta llamados, 2002-2026. */
export const DGC_METHODS = [{ key: "directa", n: 2156 }, { key: "abreviada", n: 566 }, { key: "publica", n: 99 }, { key: "excepcion", n: 78 }, { key: "concurso", n: 49 }, { key: "otros", n: 18 }]

/** Los de mayor monto adjudicado desde 2015, sin organismos del Estado. KALTE y HRU figuran con el mismo RUT. */
export const DGC_TOP_SUPPLIERS: DgcSupplier[] = [{ name: "KALTE S.A. / HRU S.A.", spend: 7565688763, awards: 52 }, { name: "CIA RIOPLATENSE DE HOTELES S.A.", spend: 3924383147, awards: 4 }, { name: "NARANPARK S.A.", spend: 1120331216, awards: 10 }, { name: "MANTEO S.A.", spend: 1000468105, awards: 11 }, { name: "VARELA ANDRES (vigilancia)", spend: 564657591, awards: 21 }, { name: "SAMALIR S.A.", spend: 437705011, awards: 31 }, { name: "I C M S.A.", spend: 340068065, awards: 53 }, { name: "KONAMI GAMING INC", spend: 316547902, awards: 15 }, { name: "SEVITEC LTDA", spend: 264203056, awards: 16 }, { name: "MARYSTAY S.A.", spend: 262542689, awards: 10 }]

/** `lines`: compras que tienen al menos un renglón del artículo. */
export const DGC_OPS_RUBROS = [{ code: "7022", lines: 403, desc_es: "Limpieza integral de locales", desc_en: "Cleaning services" }, { code: "753", lines: 315, desc_es: "Publicidad y difusión", desc_en: "Advertising" }, { code: "14932", lines: 309, desc_es: "Certificación médica", desc_en: "Medical certification" }, { code: "8800", lines: 207, desc_es: "Asistencia médica", desc_en: "Medical assistance" }, { code: "3313", lines: 194, desc_es: "Mantenimiento de aire acondicionado", desc_en: "Air-conditioning maintenance" }, { code: "42828", lines: 160, desc_es: "Repuestos de tragamonedas", desc_en: "Slot-machine parts" }, { code: "14953", lines: 134, desc_es: "Desayuno / merienda", desc_en: "Breakfast / snacks" }, { code: "3960", lines: 73, desc_es: "Servicio de vigilancia", desc_en: "Security / surveillance" }, { code: "79764", lines: 68, desc_es: "Consumición de cortesía", desc_en: "Courtesy consumption" }, { code: "9213", lines: 67, desc_es: "Transporte de valores", desc_en: "Cash-in-transit" }]

export const excepcionTotal = RUBROS_MAP.filter(r => r.cat !== 'competitivo').reduce((s, r) => s + r.dgc, 0)
export const licitadoTotal = RUBROS_MAP.filter(r => r.cat === 'competitivo').reduce((s, r) => s + r.dgc, 0)


export type Locale = 'es' | 'en'
export const INV_CONTENT = {
  "es": {
    "common": {
      "source": "Fuente: Compras Estatales (OCDS)",
      "updated": "datos al 18/07/2026",
      "method": "Método",
      "ficha": "Ficha",
      "official": "Ver ficha oficial",
      "verified": "Verificado en el portal",
      "readMore": "Leer la investigación",
      "backToHub": "Todas las investigaciones",
      "disclaimerTitle": "Cómo leer esta investigación",
      "disclaimer": [
        "Es un análisis de datos de contratación pública, que son registro público. Documenta hechos verificables —montos, fechas, proveedores, método de compra— y señala patrones que ameritan escrutinio, distinguiendo lo probado de lo que es una pregunta abierta.",
        "Una compra por excepción, un precio alto o una concentración de proveedores no constituye, por sí sola, prueba de irregularidad o delito. Muchas contrataciones pueden tener justificación administrativa válida. El objetivo es habilitar el control ciudadano, no emitir un veredicto.",
        "Se nombran empresas y personas únicamente en su carácter de proveedores del Estado, tal como figuran en el sistema oficial. Quien quiera aportar su descargo o corregir un dato puede hacerlo, y se incorporará."
      ]
    },
    "cat": {
      "competitivo": "Competitivo",
      "lockin": "Lock-in · excepción",
      "hospitalidad": "Hospitalidad · excepción"
    },
    "method": {
      "directa": "Compra Directa",
      "abreviada": "Licitación Abreviada",
      "publica": "Licitación Pública",
      "concurso": "Concurso de Precios",
      "excepcion": "Compra por Excepción",
      "otros": "Concesión / otros"
    },
    "rubro": {
      "cortesia": "Consumición de cortesía",
      "desayuno": "Desayuno / merienda",
      "repuestos": "Repuestos de tragamonedas",
      "atm": "Cajeros ATM (máquinas)",
      "fichas": "Fichas de casino",
      "caja": "Mant. caja fuerte",
      "camaras": "Mant. cámaras de vigilancia",
      "mantatm": "Mant. cajeros ATM"
    },
    "chart": {
      "median": "Mediana",
      "unit": "unidad"
    },
    "hub": {
      "readMore": "Seguir leyendo",
      "kicker": "Con la tuya, contribuyente · Investigaciones",
      "title": "Adónde fue tu plata",
      "dek": "Investigaciones de datos abiertos sobre el gasto del Estado uruguayo. Cada una arranca en un número del sistema de Compras Estatales, se verifica en la fuente oficial y termina con lo que cualquiera puede volver a chequear. Sin sesgo, con enlaces.",
      "serieTag": "Serie",
      "serieTitle": "Casinos del Estado",
      "serieIntro": "La Dirección General de Casinos (Ministerio de Economía y Finanzas) opera el monopolio estatal del juego: cuatro casinos y unas 30 salas. Es rentable —USD 65 M de ganancia en 2024— y por eso mismo su gasto merece control. Estas investigaciones siguen su contratación rubro por rubro.",
      "cardCasinos": {
        "eyebrow": "La investigación completa",
        "title": "Casinos del Estado: todo el gasto",
        "dek": "6.853 adjudicaciones desde 2002. Siete de cada diez pesos adjudicados desde 2015 son alquileres de salas de juego.",
        "tags": [
          "$ 19.372 M desde 2015",
          "método verificado",
          "concentración"
        ]
      },
      "cardCortesia": {
        "eyebrow": "Art. 79764 · deep-dive",
        "title": "La consumición de cortesía",
        "dek": "Más de 74 millones en comida y bebida regalada a los jugadores, adjudicados por «proveedor exclusivo»… a 23 proveedores distintos. Un proveedor cobra 4× lo que los demás, sin variar en años.",
        "tags": [
          "TOCAF Art. 33.3",
          "precio fijo 4×",
          "roster cerrado"
        ]
      },
      "serieImTitle": "Intendencias",
      "serieImIntro": "Los gobiernos departamentales manejan una parte enorme del gasto público y rinden cuentas de forma despareja. Estas investigaciones miran adónde va su plata, empezando por la más grande: Montevideo, en el peor déficit en una década.",
      "cardIm": {
        "eyebrow": "Gobiernos departamentales",
        "title": "Montevideo en rojo: el gasto discrecional",
        "dek": "En 2024 la Intendencia cerró con el mayor déficit en diez años (USD 82,6 M) y siguió pagando publicidad, espectáculos y catering. El gasto discrecional, contrato por contrato.",
        "tags": [
          "déficit ×8",
          "$400 M discrecional",
          "cada ficha enlazada"
        ]
      },
      "cardTvciudad": {
        "eyebrow": "Intendencia de Montevideo",
        "title": "TV Ciudad: cuánto cuesta el canal municipal",
        "dek": "El canal de la Intendencia cuesta entre USD 8 y 10 millones al año, pero casi no deja rastro en las compras: se financia por presupuesto. Lo que sí queda registrado, más el presupuesto, la publicidad, la NBA y los recortes.",
        "tags": [
          "≈ USD 8–10 M/año",
          "publicidad ×5",
          "solo 20 registros"
        ]
      },
      "serieEmpTitle": "Empresas señaladas",
      "serieEmpIntro": "Partimos de empresas señaladas por la prensa y la Justicia por corrupción o irregularidades con el Estado, y las cruzamos contra la base para ver si el señalamiento deja rastro en los datos abiertos. Algunas aparecen de cuerpo entero; las más grandes casi no se ven.",
      "cardEmpresas": {
        "eyebrow": "El catálogo",
        "title": "¿Lo confirma la base?",
        "dek": "Más de 25 empresas señaladas por corrupción con el Estado, cruzadas una por una contra Compras Estatales. Cuáles son verificables en los datos, cuáles quedan fuera del alcance y por qué. Cada caso con su estado legal y su fuente.",
        "tags": [
          "Prensa + Justicia",
          "cruzado con la base",
          "cada dato con fuente"
        ]
      },
      "cardAsse": {
        "eyebrow": "Salud · ASSE",
        "title": "ITHG: 5 fichas para US$ 20 millones",
        "dek": "Una «proveedora marítima» concentró el 96% de los traslados de ASSE por compra directa. La base registra $33 M; la auditoría y el Tribunal de Cuentas, más de $2.000 M. La invisibilidad del gasto directo, medida.",
        "tags": [
          "96,47% de los traslados",
          "US$ 800 mil por 1 ambulancia",
          "denuncia penal 2026"
        ]
      },
      "cardSaturno": {
        "eyebrow": "Defensa · FF.AA.",
        "title": "Saturno: la carne de los cuarteles",
        "dek": "333 contratos por $ 894 M con el INDA y las tres fuerzas. En la Armada, un faltante de 57 toneladas de bondiola terminó en la Fiscalía de Delitos Económicos.",
        "tags": [
          "$ 894 M adjudicados",
          "faltante 57 toneladas",
          "causa penal"
        ]
      },
      "seriePaisTitle": "El país en números",
      "seriePaisIntro": "La única serie que no arranca en un contrato. Arranca en una discusión de sobremesa —«cada vez estamos peor»— y la contesta con series oficiales en vez de con una opinión, incluidas las que le dan la razón al pesimismo.",
      "cardMejorPeor": {
        "eyebrow": "52 series oficiales · 2004–2026",
        "title": "¿Cada vez estamos peor?",
        "dek": "Contra 2004 mejoraron 21 indicadores y empeoraron 2. Contra 2014 se frenaron 10 y empeoraron 4: homicidios, suicidios, desempleo y deuda. Mientras tanto, 87% está conforme con su vida y sólo 41% cree que el país progresa.",
        "tags": [
          "dos años de referencia",
          "homicidios ×1,7",
          "brecha yo/país: 46 pts"
        ]
      },
      "cardDiario": {
        "eyebrow": "Se publica todas las mañanas",
        "title": "Hallazgos del día",
        "dek": "Un hallazgo medido por día sobre el registro de compras: saltos de gasto, rubros concentrados, licitaciones con una sola oferta, precios que el control automático no pudo explicar. Cada uno dice qué falta para afirmar más.",
        "tags": [
          "8 carriles de medición",
          "verificador automático",
          "sin veredictos"
        ]
      },
      "cardVivienda": {
        "eyebrow": "Ley 18.795 · 2011–2026",
        "title": "La vivienda que el Estado no compra",
        "dek": "El régimen de vivienda promovida lleva 52.713 viviendas promovidas y 30.525 terminadas, y no deja un solo contrato en el registro de compras. La DGI publica su costo en cinco líneas sueltas y ningún total. El Ministerio de Vivienda contestó que sólo podía informar el IVA.",
        "tags": [
          "cero contratos",
          "61% monoambiente o 1 dormitorio",
          "sin apertura territorial"
        ]
      },
      "cardSuicidios": {
        "eyebrow": "MSP 1997–2025 · corpus 2002–2026",
        "title": "Siete compras contra el suicidio en veinticuatro años",
        "dek": "Uruguay mide su tasa de suicidio con precisión y la publica desde 1997. En 1.639.165 compras del Estado, la palabra aparece siete veces. La Estrategia Nacional 2021-2025 no pide plata: pide 76 horas semanales.",
        "tags": [
          "668 muertes en 2025",
          "19,16 cada 100.000",
          "7 compras en 24 años"
        ]
      },
      "cardDocumentoFa": {
        "eyebrow": "Documento del VIII Congreso · agosto de 2026",
        "title": "El documento del FA, contado por cinco medios y medido contra tres fuentes",
        "dek": "El Plenario Nacional aprobó 63 páginas y el partido las publicó seis días después. Medimos su texto y chequeamos cinco de sus afirmaciones: dos se confirman, una se corrige por 30 millones de dólares y dos no se pueden decidir con dato público.",
        "tags": [
          "«85% de 63 prioridades» no está en el texto",
          "3 de 17 menciones de seguridad",
          "US$ 970 M, no 1.000"
        ]
      },
      "cardSunca": {
        "eyebrow": "Convenio del Grupo 9 · 2026–2031",
        "title": "Cuatro horas menos: qué ganó la construcción y por dónde pasa la cuenta",
        "dek": "La jornada baja de 44 a 40 horas sin bajar el salario. Las cuatro cifras de costo que circularon no citan estudio. La que sí se puede medir está en los rubros del saneamiento de OSE adjudicado en 2024: ajuste paramétrico y leyes sociales son el 20,59%.",
        "tags": [
          "−9,09% de horas, +10,00% por hora",
          "20,59% del contrato de OSE",
          "7 contratos son el 69,96%"
        ]
      },
      "cardGenero": {
        "eyebrow": "Series · Se actualiza cada lunes",
        "title": "Gasto en políticas de género y diversidad",
        "dek": "El feed no etiqueta el tema: se reconstruye desde el texto de cada contrato. Aparecen tres cosas: el gasto medible es chico, casi todo es atención a víctimas de violencia, y 8 de cada 10 contratos no tienen monto cargado.",
        "tags": [
          "datos en vivo",
          "método publicado",
          "cinco proveedores concentran"
        ]
      },
      "cardDatacenter": {
        "eyebrow": "Investigación propia · Registros públicos",
        "title": "El datacenter que no está en las compras del Estado",
        "dek": "Buscamos la obra más grande que se construye en Canelones en los 2,18 millones de registros de compras. No aparece: ni la empresa, ni el parque, ni la ruta. El rastro está en el Diario Oficial y en el expediente ambiental.",
        "tags": [
          "Resolución 65/024",
          "padrones 47.827-47.832",
          "cero en compras"
        ]
      },
      "cardHallazgos": {
        "eyebrow": "Hallazgos propios",
        "title": "Lo que encontramos nosotros",
        "dek": "Cosas que salieron de medir el registro de compras y que no estaban en ninguna crónica. Cada una dice qué norma pondría en juego, qué falta para poder afirmarlo y quién tiene que responder.",
        "tags": [
          "32 hallazgos",
          "sin cobertura previa",
          "se vuelven a medir con un comando"
        ]
      },
      "cardCompetencia": {
        "eyebrow": "Investigación propia · Oferentes",
        "title": "El llamado parecía competitivo",
        "dek": "En 852 de las 4.372 compras competitivas que pudimos mirar se presentó una sola empresa. En otras 24, dos de las que competían entre sí comparten teléfono o domicilio declarado ante el Estado.",
        "tags": [
          "19,5 % con una sola oferta",
          "8 pares vinculados",
          "un 93,8 % que no publicamos"
        ]
      },
      "cardNichos": {
        "eyebrow": "Investigación propia · Mercado",
        "title": "Nichos para venderle al Estado",
        "dek": "Con un solo oferente, el Estado paga 26 % más por el mismo artículo que con seis o más. Buscamos los rubros donde ofertan una o dos empresas y donde, además, ganan empresas nuevas.",
        "tags": [
          "17.530 compras medidas",
          "7 rubros abiertos",
          "3 que parecen nicho y no lo son"
        ]
      },
      "cardMonopolios": {
        "eyebrow": "Investigación propia · Monopolios",
        "title": "Los monopolios estatales, de los dos lados del mostrador",
        "dek": "Nueve empresas públicas con monopolio legal le facturaron al resto del Estado 32.983 millones de pesos. Comprando, adjudicaron cerca de 651.800 millones: veinte veces más, y ahí sí puede haber competencia.",
        "tags": [
          "2,00 % vendiendo",
          "44,66 % comprando",
          "69,1 % se lo paga otra empresa pública"
        ]
      },
      "cardAntel": {
        "eyebrow": "Investigación propia · Tercerización",
        "title": "«La cuadrilla de Antel»: quién instala la fibra y qué cobra",
        "dek": "La cuadrilla trabaja para una empresa contratista: está en el pliego. El precio del dicho no cierra. Y de 172 llamados de obra de red, sólo dos dicen quién trabaja en la red.",
        "tags": [
          "11 de 172 con adjudicatario",
          "4,8 % vs 82,5 % de OSE",
          "el rubro 210.80.50 existe"
        ]
      },
      "cardMensajes": {
        "eyebrow": "Series · Catálogo SICE",
        "title": "Qué compra el Estado cuando compra palabras",
        "dek": "En más de 83.000 artículos del catálogo no existe un código para un currículo ni un texto escolar: el Estado no tiene forma de comprar una idea. Sí compra el vehículo —publicidad, imprenta, cursos, libros— por 11.000 millones.",
        "tags": [
          "publicidad: la capa mayor",
          "0 códigos de contenido",
          "3 artefactos excluidos"
        ]
      },
      "cardCanales": {
        "eyebrow": "Series · Medios y pauta oficial",
        "title": "Los canales privados: cuánto de su ingreso es pauta del Estado",
        "dek": "Canal 12 perdió $150 millones en 2025. Los tres canales de Montevideo facturan cifras parecidas. La pauta oficial que deja rastro no llega al 0,5% de ese ingreso, y el resto no se puede seguir.",
        "tags": [
          "0,27% del ingreso",
          "la pérdida = 58 veces la pauta",
          "ANTEL: 5 líneas en 22 años"
        ]
      },
      "methodTag": "Método",
      "methodTitle": "Cómo se hace cada una",
      "how": [
        {
          "n": "Datos abiertos",
          "h": "Empieza en la fuente",
          "p": "Todo sale de Compras Estatales (OCDS, catalogodatos.gub.uy), la misma base que alimenta el sitio. Nada de números sin origen."
        },
        {
          "n": "Verificación",
          "h": "Se chequea a mano",
          "p": "El método de compra, el monto y el proveedor se confirman abriendo la ficha oficial de cada contrato. Cada afirmación fuerte tiene su enlace."
        },
        {
          "n": "Sin veredicto",
          "h": "Marca, no acusa",
          "p": "Se distinguen los hechos de las preguntas abiertas. Un patrón no es un delito: se señala dónde pedir el expediente, y se incluye el descargo del organismo."
        }
      ],
      "soonTag": "En curso",
      "soonTitle": "Próximas líneas",
      "soon": [
        {
          "emoji": "🍸",
          "eyebrow": "Aguas arriba",
          "title": "Las concesiones de bar",
          "dek": "La defensa de la «exclusividad» se apoya en que cada sala tiene un concesionario de bar. La pregunta que falta: cómo y con qué competencia se adjudicó cada concesión."
        },
        {
          "emoji": "🏛️",
          "eyebrow": "Más organismos",
          "title": "El resto del Estado",
          "dek": "El mismo método aplicado a otras reparticiones: dónde se concentra el gasto, quién gana sin competencia y qué patrones se repiten."
        }
      ]
    },
    "casinos": {
      "fileOrg": "Dirección General de Casinos",
      "filePeriod": "2002–2026",
      "fileInciso": "05 · UE 013",
      "kicker": "Investigación completa · Con la tuya, contribuyente",
      "title": "Todo el gasto de Casinos del Estado",
      "dek": "La Dirección General de Casinos registra 6.853 adjudicaciones desde 2002. Siete de cada diez pesos adjudicados desde 2015 son alquileres de salas de juego.",
      "chips": [
        "6.853 adjudicaciones",
        "$ 19.372 M desde 2015",
        "2002–2026",
        "MEF · Inciso 05"
      ],
      "statContracts": "adjudicaciones 2002–2026",
      "statCapped": "adjudicado desde 2015",
      "statCappedSub": "medido el 24 de diciembre de 2026",
      "statRubros": "artículos distintos comprados",
      "statExcepcion": "del monto de los ocho rubros verificados, por «proveedor exclusivo»",
      "queTag": "Qué compra",
      "queTitle": "El alquiler se lleva la plata; la limpieza, los trámites",
      "queIntro": "Desde 2015, 55 adjudicaciones de alquiler de salas y locales suman $ 13.647 M, el 70 % de lo adjudicado. Una sola, de diciembre de 2025, compromete US$ 97,9 M por 180 meses. El resto se reparte en miles de compras chicas. Estos son los artículos que más se repiten.",
      "queChart": "Los diez artículos con más adjudicaciones",
      "comoTag": "Cómo compra",
      "comoTitle": "La licitación pública es la excepción",
      "comoIntro": "El TOCAF pone la licitación pública como regla general. De los 2.966 llamados de Casinos con método publicado, 99 son licitaciones públicas. La compra directa y sus variantes son la mayoría.",
      "comoChart": "Método de los llamados, 2002–2026",
      "comoFindingTitle": "2.156 compras directas, 99 licitaciones públicas",
      "comoFinding": "Una compra directa puede ser correcta: un repuesto urgente, un monto chico. La cantidad de llamados no mide la plata. Sí muestra cuántas veces el organismo eligió sin una licitación.",
      "mapaTag": "El mapa",
      "mapaTitle": "Qué se licita y qué se compra sin licitar",
      "mapaIntro": "Verificamos, ficha por ficha, el método de ocho rubros. Aparece una lógica: los bienes que se pueden especificar en un pliego se licitan; la excepción de «exclusividad» queda para el hardware propietario y para la hospitalidad.",
      "mapaChart": "Ocho rubros por método (monto a julio de 2026)",
      "mapaExcepcion": "por «proveedor exclusivo»",
      "mapaLicitado": "licitado",
      "provTag": "Los proveedores",
      "provTitle": "A quién le adjudica",
      "provIntro": "Los diez proveedores con más monto adjudicado desde 2015. Quedan afuera los organismos del Estado. En las compras con varios ganadores, cada uno cuenta sus renglones.",
      "provChart": "Adjudicado por proveedor, 2015–2026",
      "provNote": "Los cuatro primeros alquilan salas. KALTE y HRU figuran con el mismo RUT en el registro oficial, por eso van juntos. Los alquileres de NARANPARK, MANTEO y GADAMIX tienen renovaciones anuales que repiten el contrato entero, de 180 o 200 meses. Acá cada renovación cuenta 12 meses. Hasta el 24 de diciembre de 2026 esta página publicaba $ 15.400 M y 11.630 contratos: el monto recortaba alquileres reales, y la cuenta sumaba también llamados y modificaciones.",
      "deepTag": "Deep-dive",
      "deepTitle": "La punta del ovillo: la cortesía",
      "deepDek": "El rubro donde la excepción de «exclusividad» se vuelve más difícil de sostener: la comida y bebida que se regala a los jugadores. 23 proveedores para un servicio «exclusivo».",
      "sourcesTitle": "Fuentes",
      "sourcesLicitado": "Rubros licitados",
      "sourcesExcepcion": "Rubros por excepción",
      "sourcesNorm": "Normativa y datos"
    },
    "cortesia": {
      "fileArt": "Art. 79764",
      "fileOrg": "Dirección General de Casinos",
      "filePeriod": "2021–2026",
      "kicker": "Investigación · Con la tuya, contribuyente",
      "title": "La consumición de cortesía",
      "dek": "El Estado adjudicó más de 74 millones de pesos en comida y bebida para regalar a los clientes de sus casinos. Las diez compras que abrimos invocan la excepción de «proveedor exclusivo». Los proveedores son 23.",
      "chips": [
        "68 contratos",
        "23 proveedores",
        "1 comprador",
        "Excepción · TOCAF 33.3"
      ],
      "statTotal": "gasto del artículo 79764",
      "statTotalSub": "≈ USD 1,85 M · medido el 24 de diciembre de 2026",
      "tiles": [
        {
          "n": "68",
          "l": "contratos",
          "s": "2021 → 2026"
        },
        {
          "n": "23",
          "l": "proveedores distintos",
          "s": "para un servicio «exclusivo»"
        },
        {
          "n": "100%",
          "l": "de un solo comprador",
          "s": "Dirección General de Casinos"
        },
        {
          "n": "3,9×",
          "l": "precio máx. sobre la mediana",
          "s": "$ 211.749 vs $ 54.645"
        }
      ],
      "queTag": "Contexto",
      "queTitle": "Qué es «consumición de cortesía»",
      "que": [
        "La partida con la que el casino estatal compra comida y bebida para regalarla a sus jugadores —en la jerga, un comp: un incentivo de fidelización calibrado a lo que el jugador pierde en promedio—. La DGC dice que se ampara en una norma de 1998 y en su Resolución 140/2021.",
        "El rubro saltó a la prensa en marzo de 2021 por una compra de $ 880.000 al año en la sala de Minas. Lo que sigue no es esa polémica puntual, sino el agregado completo del rubro —todas las salas, todos los años— reconstruido desde el sistema oficial."
      ],
      "hallazgoTag": "El hallazgo central",
      "hallazgoTitle": "Un servicio «exclusivo» que tiene 23 proveedores",
      "hallazgoKicker": "Método · verificado en Compras Estatales",
      "hallazgoH": "Compra por Excepción — TOCAF, Art. 33, numeral 3",
      "hallazgoP": "Cada adjudicación que revisamos se resolvió como Compra por Excepción, invocando la causal de proveedor exclusivo: la vía que permite contratar directo, sin licitación y sin tope de monto, cuando —y solo cuando— el bien o servicio lo provee un único oferente insustituible.",
      "hallazgoLaw": "TOCAF Art. 33, lit. D, num. 3 — habilita la contratación directa para «bienes o servicios cuya fabricación o suministro sea exclusivo… que no puedan ser sustituidos por elementos similares».",
      "contraA": "La causal invocada",
      "contraAp": "«Suministro exclusivo… que no puede ser sustituido.» Un único proveedor posible.",
      "contraB": "Lo que muestran los datos",
      "contraBp": "23 proveedores adjudicados para el mismo artículo, rotando año a año.",
      "balanceH": "La otra campana · el descargo de la DGC",
      "balance": [
        "La DGC explica que compra por excepción porque el concesionario del bar de cada sala tiene la exclusividad de vender dentro de ese local. Y en parte se sostiene: Nifelar S.A. explota el bar del estatal Argentino Hotel; Videst S.A. es catering.",
        "Pero eso traslada la pregunta un nivel más arriba: si la exclusividad nace de la concesión del bar, ¿cómo y con qué competencia se adjudicó cada concesión? Y no explica por qué aparecen varios proveedores en el mismo período, ni por qué uno cobra 4× lo que otros por la misma «unidad»."
      ],
      "scatterTag": "La evidencia · precio por unidad",
      "scatterTitle": "El precio de la misma «unidad» va de $ 8.333 a $ 211.749",
      "scatterIntro": "Cada punto es un contrato. La línea marca la mediana ($ 54.645). En rojo, Código de Barras SRL: cobra siempre exactamente $ 211.749 —casi cuatro veces la mediana, sin moverse un peso entre 2021 y 2024—.",
      "scatterLegendRest": "Resto de proveedores",
      "scatterLegendCdb": "Código de Barras SRL (precio fijo)",
      "obsTag": "Observaciones",
      "obsTitle": "Patrones que ameritan mirada",
      "obs": [
        {
          "tag": "Precio fijo",
          "h": "Casi 4× la mediana, sin variar en años",
          "p": "Código de Barras SRL facturó exactamente $ 211.749 por unidad en 2021, 2023 y dos veces en 2024. No se movió un peso pese a la inflación."
        },
        {
          "tag": "Roster cerrado",
          "h": "La misma bolsa rota entre dos rubros",
          "p": "De los 23 proveedores de cortesía, 12 también proveen el desayuno/merienda del mismo comprador. Un círculo estable de caterers."
        },
        {
          "tag": "Sumas redondas",
          "h": "Diez montos múltiplos de 50.000",
          "p": "10 de 70 líneas cierran en cifras redondas —$ 300.000, $ 2.100.000, $ 5.100.000— más de una suma pactada que de un precio competido."
        },
        {
          "tag": "Línea fantasma",
          "h": "Una adjudicación de $ 2,5 M con cantidad cero",
          "p": "La compra 1219789 (2025) registra una línea con cantidad = 0 que arrastra un total de $ 2.527.322."
        },
        {
          "tag": "Escalada",
          "h": "Un precio casi se triplica",
          "p": "Naves Cramer pasó de $ 47.814/u (2023) a $ 141.667 (mayo 2026, compra de $ 5,1 M). Otras dos compras suyas de 2026 valen $ 64.549 y $ 50.205 por unidad."
        },
        {
          "tag": "Punto ciego",
          "h": "El detector estadístico no marca nada",
          "p": "De 7.315 alertas de precio en la base, cero caen acá: la «UNIDAD» no significa nada físico y la dispersión entierra hasta el premium 4×."
        }
      ],
      "ledgerTag": "La evidencia · libro mayor",
      "ledgerTitle": "Las 70 líneas, una por una",
      "ledgerIntro": "Cada fila enlaza a su ficha en el sitio. Resaltadas: el precio fijo de Código de Barras y la línea de cantidad cero.",
      "colDate": "Fecha",
      "colSup": "Proveedor",
      "colQty": "Cant.",
      "colUnit": "Precio unit.",
      "colTot": "Total",
      "colMethod": "Método",
      "colFicha": "Ficha",
      "consultar": "consultar ficha",
      "sourcesTitle": "Fuentes"
    }
  },
  "en": {
    "common": {
      "source": "Source: state procurement (OCDS)",
      "updated": "data as of 2026-07-18",
      "method": "Method",
      "ficha": "Record",
      "official": "View official record",
      "verified": "Verified on the portal",
      "readMore": "Read the investigation",
      "backToHub": "All investigations",
      "disclaimerTitle": "How to read this investigation",
      "disclaimer": [
        "This is an analysis of public procurement data, which is public record. It documents verifiable facts — amounts, dates, suppliers, procurement method — and flags patterns worth scrutiny, keeping proven facts apart from open questions.",
        "An exception purchase, a high price or supplier concentration is not, on its own, proof of wrongdoing. Many contracts may have valid administrative justification. The goal is to enable citizen oversight, not to issue a verdict.",
        "Companies and people are named only as state suppliers, as they appear in the official system. Anyone named may add their response or correct a figure, and it will be incorporated."
      ]
    },
    "cat": {
      "competitivo": "Competitive",
      "lockin": "Lock-in · exception",
      "hospitalidad": "Hospitality · exception"
    },
    "method": {
      "directa": "Direct purchase",
      "abreviada": "Abbreviated tender",
      "publica": "Public tender",
      "concurso": "Price contest",
      "excepcion": "Exception purchase",
      "otros": "Concession / other"
    },
    "rubro": {
      "cortesia": "Courtesy consumption",
      "desayuno": "Breakfast / snacks",
      "repuestos": "Slot-machine parts",
      "atm": "ATM machines",
      "fichas": "Casino chips",
      "caja": "Safe maintenance",
      "camaras": "CCTV maintenance",
      "mantatm": "ATM maintenance"
    },
    "chart": {
      "median": "Median",
      "unit": "unit"
    },
    "hub": {
      "readMore": "Keep reading",
      "kicker": "Con la tuya, contribuyente · Investigations",
      "title": "Where your money went",
      "dek": "Open-data investigations into Uruguayan state spending. Each starts from a number in the state procurement system, is verified against the official source, and ends with something anyone can re-check. No bias, with links.",
      "serieTag": "Series",
      "serieTitle": "State Casinos",
      "serieIntro": "The Directorate of Casinos (Ministry of Economy) runs the state gambling monopoly: four casinos and ~30 halls. It is profitable — USD 65 M in 2024 — which is exactly why its spending deserves oversight. These investigations follow its contracting rubro by rubro.",
      "cardCasinos": {
        "eyebrow": "The full investigation",
        "title": "State Casinos: all the spending",
        "dek": "6,853 awards since 2002. Seven of every ten pesos awarded since 2015 are leases of gaming halls.",
        "tags": [
          "$19,372 M since 2015",
          "method verified",
          "concentration"
        ]
      },
      "cardCortesia": {
        "eyebrow": "Art. 79764 · deep-dive",
        "title": "Courtesy consumption",
        "dek": "More than 74 million pesos of food and drink comped to gamblers, awarded as “exclusive supplier”… to 23 different suppliers. One bills 4× the rest, unchanged for years.",
        "tags": [
          "TOCAF Art. 33.3",
          "flat 4× price",
          "closed roster"
        ]
      },
      "serieImTitle": "Departmental governments",
      "serieImIntro": "Departmental governments handle a huge share of public spending and report unevenly. These investigations look at where their money goes, starting with the biggest: Montevideo, in its worst deficit in a decade.",
      "cardIm": {
        "eyebrow": "Departmental governments",
        "title": "Montevideo in the red: the discretionary spend",
        "dek": "In 2024 the city posted its biggest deficit in ten years (USD 82.6 M) and kept paying for advertising, shows and catering. The discretionary spend, contract by contract.",
        "tags": [
          "deficit ×8",
          "$400 M discretionary",
          "every file linked"
        ]
      },
      "cardTvciudad": {
        "eyebrow": "Intendencia de Montevideo",
        "title": "TV Ciudad: what the municipal channel costs",
        "dek": "The city’s TV channel costs between USD 8 and 10 million a year, yet barely shows up in procurement: it’s budget-funded. What does get recorded, plus the budget, the advertising, the NBA deal and the cuts.",
        "tags": [
          "≈ USD 8–10 M/yr",
          "advertising ×5",
          "only 20 records"
        ]
      },
      "serieEmpTitle": "Flagged companies",
      "serieEmpIntro": "We start from companies flagged by the press and the courts for corruption or irregularities with the State, and cross them against the data to see whether the flag leaves a trace in the open records. Some appear in full; the biggest barely show up.",
      "cardEmpresas": {
        "eyebrow": "The catalog",
        "title": "Does the data confirm it?",
        "dek": "Over 25 companies flagged for corruption with the State, cross-checked one by one against State procurement. Which are verifiable in the data, which fall outside its scope and why. Each case with its legal status and its source.",
        "tags": [
          "Press + courts",
          "cross-checked with the data",
          "every figure sourced"
        ]
      },
      "cardAsse": {
        "eyebrow": "Health · ASSE",
        "title": "ITHG: 5 records for US$20 million",
        "dek": "A “maritime supplier” concentrated 96% of ASSE’s transfers by direct purchase. The data shows $33 M; the audit and the Tribunal de Cuentas, over $2,000 M. The invisibility of direct spending, measured.",
        "tags": [
          "96.47% of transfers",
          "US$800k for 1 ambulance",
          "criminal complaint 2026"
        ]
      },
      "cardSaturno": {
        "eyebrow": "Defense · Armed forces",
        "title": "Saturno: the barracks’ meat",
        "dek": "333 contracts for $894 M with INDA and all three forces. In the Navy, a 57-tonne shortfall of pork ended up with the Economic Crimes Prosecutor.",
        "tags": [
          "$894 M awarded",
          "57-tonne shortfall",
          "criminal case"
        ]
      },
      "seriePaisTitle": "The country in numbers",
      "seriePaisIntro": "The one series that does not start at a contract. It starts at a dinner-table argument — \"we keep getting worse\" — and answers it with official series instead of an opinion, including the ones that prove the pessimism right.",
      "cardMejorPeor": {
        "eyebrow": "52 official series · 2004-2026",
        "title": "Are we getting worse?",
        "dek": "Against 2004, 21 indicators improved and 2 worsened. Against 2014, 10 stalled and 4 worsened: homicides, suicides, unemployment and debt. Meanwhile 87% are satisfied with their own life and only 41% think the country is progressing.",
        "tags": [
          "two reference years",
          "homicides x1.7",
          "me/country gap: 46 pts"
        ]
      },
      "cardDiario": {
        "eyebrow": "Published every morning",
        "title": "Daily findings",
        "dek": "One measured finding a day from the procurement record: spending jumps, concentrated categories, tenders with a single bid, prices the automatic review could not explain. Each one states what is still missing to say more.",
        "tags": [
          "8 measurement lanes",
          "automatic checker",
          "no verdicts"
        ]
      },
      "cardVivienda": {
        "eyebrow": "Law 18.795 · 2011-2026",
        "title": "The housing the state does not buy",
        "dek": "The promoted housing regime has 52,713 homes promoted and 30,525 finished, and leaves not one contract in the procurement record. The tax office publishes its cost in five loose lines and no total. The Housing Ministry answered that it could only report VAT.",
        "tags": [
          "zero contracts",
          "61% studio or 1-bedroom",
          "no territorial breakdown"
        ]
      },
      "cardSuicidios": {
        "eyebrow": "Health Ministry 1997-2025 · corpus 2002-2026",
        "title": "Seven purchases against suicide in twenty-four years",
        "dek": "Uruguay measures its suicide rate precisely and has published it since 1997. Across 1,639,165 state purchases the word appears seven times. The 2021-2025 National Strategy does not ask for money: it asks for 76 weekly hours.",
        "tags": [
          "668 deaths in 2025",
          "19.16 per 100,000",
          "7 purchases in 24 years"
        ]
      },
      "cardDocumentoFa": {
        "eyebrow": "VIII Congress document · August 2026",
        "title": "The Frente Amplio document, told by five outlets and measured against three sources",
        "dek": "The National Plenary approved 63 pages and the party published them six days later. We measured its text and checked five of its claims: two hold, one is off by 30 million dollars, and two cannot be settled with public data.",
        "tags": [
          "\"85% of 63 priorities\" is not in the text",
          "3 of 17 security mentions",
          "US$ 970 M, not 1,000"
        ]
      },
      "cardSunca": {
        "eyebrow": "Group 9 agreement · 2026-2031",
        "title": "Four hours less: what construction won, and where the bill lands",
        "dek": "The working week falls from 44 to 40 hours with no pay cut. The four cost figures that circulated cite no study. The one that can be measured is in the price lines of the OSE sanitation contract awarded in 2024: parametric adjustment plus social contributions are 20.59%.",
        "tags": [
          "-9.09% hours, +10.00% per hour",
          "20.59% of the OSE contract",
          "7 contracts are 69.96%"
        ]
      },
      "cardGenero": {
        "eyebrow": "Series · Refreshed every Monday",
        "title": "Spending on gender and diversity policy",
        "dek": "The feed does not label the subject: it is rebuilt from each contract text. Three things surface: the measurable spend is small, almost all of it is victim support, and 8 in 10 contracts carry no amount.",
        "tags": [
          "live data",
          "method published",
          "five suppliers concentrate it"
        ]
      },
      "cardDatacenter": {
        "eyebrow": "Own investigation · Public records",
        "title": "The data center that is not in state procurement",
        "dek": "We searched for the largest construction under way in Canelones across 2.18 million procurement records. It is not there: not the company, not the park, not the road. The trail is in the Official Gazette and the environmental file.",
        "tags": [
          "Resolution 65/024",
          "plots 47,827-47,832",
          "zero in procurement"
        ]
      },
      "cardHallazgos": {
        "eyebrow": "Our own findings",
        "title": "What we found ourselves",
        "dek": "Things that came out of measuring the procurement record and were in no news story. Each one states which law it would engage, what is missing before it can be asserted, and who has to answer.",
        "tags": [
          "32 findings",
          "no prior coverage",
          "re-measured with one command"
        ]
      },
      "cardCompetencia": {
        "eyebrow": "Own investigation · Bidders",
        "title": "The tender looked competitive",
        "dek": "In 852 of the 4,372 competitive purchases we could inspect, exactly one company bid. In another 24, two of the firms bidding against each other share a phone number or the address they filed with the State.",
        "tags": [
          "19.5% single offer",
          "8 linked pairs",
          "a 93.8% we did not publish"
        ]
      },
      "cardNichos": {
        "eyebrow": "Own investigation · Market",
        "title": "Niches for selling to the State",
        "dek": "With a sole bidder, the State pays 26% more for the same item than with six or more. We looked for categories where one or two companies bid and where new companies also win.",
        "tags": [
          "17,530 purchases measured",
          "7 open categories",
          "3 that look like a niche and are not"
        ]
      },
      "cardMonopolios": {
        "eyebrow": "Own investigation · Monopolies",
        "title": "State monopolies, from both sides of the counter",
        "dek": "Nine state companies with a legal monopoly billed the rest of the state 32,983 million pesos. As buyers they awarded about 651,800 million: twenty times more, and that is where competition is possible.",
        "tags": [
          "2.00% selling",
          "44.66% buying",
          "69.1% paid by another state company"
        ]
      },
      "cardAntel": {
        "eyebrow": "Own investigation · Outsourcing",
        "title": "\"The Antel crew\": who installs the fibre and what they charge",
        "dek": "The crew works for a contractor: it is in the tender documents. The price in the saying does not add up. And of 172 network-works tenders, only two say who works on the network.",
        "tags": [
          "11 of 172 name a winner",
          "4.8% vs OSE's 82.5%",
          "line item 210.80.50 is real"
        ]
      },
      "cardMensajes": {
        "eyebrow": "Series · SICE catalogue",
        "title": "What the State buys when it buys words",
        "dek": "Across more than 83,000 catalogue articles there is no code for a curriculum or a school textbook: the State cannot buy an idea. It does buy the vehicle — advertising, printing, courses, books — for 11,000 million.",
        "tags": [
          "advertising leads",
          "0 content codes",
          "3 artifacts excluded"
        ]
      },
      "cardCanales": {
        "eyebrow": "Series · Media and official advertising",
        "title": "The private channels: how much of their income is State advertising",
        "dek": "Channel 12 lost $150 million in 2025. Montevideo's three channels bill similar figures. The official advertising that leaves a trace never reaches 0.5% of that income, and the rest cannot be followed.",
        "tags": [
          "0.27% of income",
          "the loss = 58× the advertising",
          "ANTEL: 5 lines in 22 years"
        ]
      },
      "methodTag": "Method",
      "methodTitle": "How each one is done",
      "how": [
        {
          "n": "Open data",
          "h": "Starts at the source",
          "p": "Everything comes from state procurement (OCDS, catalogodatos.gub.uy), the same base that powers the site. No numbers without an origin."
        },
        {
          "n": "Verification",
          "h": "Checked by hand",
          "p": "The procurement method, amount and supplier are confirmed by opening each contract official record. Every strong claim has its link."
        },
        {
          "n": "No verdict",
          "h": "Flags, does not accuse",
          "p": "Facts are kept apart from open questions. A pattern is not a crime: it points to where to request the file, and includes the agency response."
        }
      ],
      "soonTag": "In progress",
      "soonTitle": "Next lines",
      "soon": [
        {
          "emoji": "🍸",
          "eyebrow": "Upstream",
          "title": "The bar concessions",
          "dek": "The “exclusivity” defense rests on each hall having a bar concessionaire. The missing question: how, and with what competition, was each concession awarded?"
        },
        {
          "emoji": "🏛️",
          "eyebrow": "More agencies",
          "title": "The rest of the State",
          "dek": "The same method applied to other agencies: where spending concentrates, who wins without competition, and which patterns repeat."
        }
      ]
    },
    "casinos": {
      "fileOrg": "Directorate of Casinos",
      "filePeriod": "2002–2026",
      "fileInciso": "05 · UE 013",
      "kicker": "Full investigation · Con la tuya, contribuyente",
      "title": "All the spending of State Casinos",
      "dek": "The Directorate of Casinos records 6,853 awards since 2002. Seven of every ten pesos awarded since 2015 are leases of gaming halls.",
      "chips": [
        "6,853 awards",
        "$19,372 M since 2015",
        "2002–2026",
        "MEF · Inciso 05"
      ],
      "statContracts": "awards 2002–2026",
      "statCapped": "awarded since 2015",
      "statCappedSub": "measured on December 24, 2026",
      "statRubros": "distinct items purchased",
      "statExcepcion": "of the amount in the eight verified categories, by “exclusive supplier”",
      "queTag": "What it buys",
      "queTitle": "Rent takes the money; cleaning takes the paperwork",
      "queIntro": "Since 2015, 55 awards for leases of halls and premises add up to $13,647 M, 70% of the amount awarded. A single one, from December 2025, commits US$97.9 M over 180 months. The rest is spread over thousands of small purchases. These are the items that repeat the most.",
      "queChart": "The ten items with the most awards",
      "comoTag": "How it buys",
      "comoTitle": "Public tender is the exception",
      "comoIntro": "The TOCAF makes public tender the general rule. Of the 2,966 Casinos calls with a published method, 99 are public tenders. Direct purchase and its variants are the majority.",
      "comoChart": "Method of the calls, 2002–2026",
      "comoFindingTitle": "2,156 direct purchases, 99 public tenders",
      "comoFinding": "A direct purchase can be correct: an urgent part, a small amount. The number of calls does not measure money. It does show how many times the agency chose without a tender.",
      "mapaTag": "The map",
      "mapaTitle": "What is tendered and what is bought without a tender",
      "mapaIntro": "We verified, record by record, the method of eight rubros. A logic appears: goods that can be specified in a tender document are tendered; the “exclusivity” exception is kept for proprietary hardware and for hospitality.",
      "mapaChart": "Eight rubros by method (amount as of July 2026)",
      "mapaExcepcion": "by “exclusive supplier”",
      "mapaLicitado": "tendered",
      "provTag": "The suppliers",
      "provTitle": "Who wins the awards",
      "provIntro": "The ten suppliers that were awarded the most since 2015. State bodies are left out. In purchases with several winners, each one counts its own lines.",
      "provChart": "Awarded by supplier, 2015–2026",
      "provNote": "The first four lease gaming halls. KALTE and HRU appear under the same tax id in the official record, so they go together. The leases of NARANPARK, MANTEO and GADAMIX have yearly renewals that repeat the whole contract, 180 or 200 months. Here each renewal counts 12 months. Until December 24, 2026 this page published $15,400 M and 11,630 contracts: the amount cut out genuine leases, and the count also included calls and amendments.",
      "deepTag": "Deep-dive",
      "deepTitle": "The loose thread: courtesy consumption",
      "deepDek": "The rubro where the “exclusivity” exception is hardest to sustain: the food and drink comped to gamblers. 23 suppliers for an “exclusive” service.",
      "sourcesTitle": "Sources",
      "sourcesLicitado": "Tendered rubros",
      "sourcesExcepcion": "Exception rubros",
      "sourcesNorm": "Rules and data"
    },
    "cortesia": {
      "fileArt": "Art. 79764",
      "fileOrg": "Directorate of Casinos",
      "filePeriod": "2021–2026",
      "kicker": "Investigation · Con la tuya, contribuyente",
      "title": "Courtesy consumption",
      "dek": "The State awarded more than 74 million pesos in food and drink to give away to casino gamblers. The ten purchases we opened invoke the “exclusive supplier” exception. There are 23 suppliers.",
      "chips": [
        "68 contracts",
        "23 suppliers",
        "1 buyer",
        "Exception · TOCAF 33.3"
      ],
      "statTotal": "spend on article 79764",
      "statTotalSub": "≈ USD 1.85 M · measured on December 24, 2026",
      "tiles": [
        {
          "n": "68",
          "l": "contracts",
          "s": "2021 → 2026"
        },
        {
          "n": "23",
          "l": "distinct suppliers",
          "s": "for an “exclusive” service"
        },
        {
          "n": "100%",
          "l": "from a single buyer",
          "s": "Directorate of Casinos"
        },
        {
          "n": "3.9×",
          "l": "max price over median",
          "s": "$ 211,749 vs $ 54,645"
        }
      ],
      "queTag": "Context",
      "queTitle": "What “courtesy consumption” is",
      "que": [
        "The budget line the state casino uses to buy food and drink to give away to its gamblers — in the jargon, a comp: a loyalty incentive calibrated to a player average loss. The DGC says it rests on a 1998 rule and its Resolution 140/2021.",
        "The item hit the press in March 2021 over an $880,000-a-year purchase at the Minas hall. What follows is not that one controversy, but the full aggregate of the rubro — all halls, all years — rebuilt from the official system."
      ],
      "hallazgoTag": "The central finding",
      "hallazgoTitle": "An “exclusive” service with 23 suppliers",
      "hallazgoKicker": "Method · verified on state procurement",
      "hallazgoH": "Exception Purchase — TOCAF, Art. 33, item 3",
      "hallazgoP": "Every award we reviewed was resolved as an Exception Purchase, invoking the exclusive-supplier ground: the route that allows direct contracting, without a tender and without an amount cap, when — and only when — a single, irreplaceable bidder supplies the good or service.",
      "hallazgoLaw": "TOCAF Art. 33, item D.3 — allows direct contracting for “goods or services of exclusive manufacture or supply… that cannot be substituted by similar items”.",
      "contraA": "The ground invoked",
      "contraAp": "“Exclusive supply… that cannot be substituted.” A single possible supplier.",
      "contraB": "What the data shows",
      "contraBp": "23 suppliers awarded for the same article, rotating year to year.",
      "balanceH": "The other side · the DGC defense",
      "balance": [
        "The DGC explains it buys by exception because each hall bar concessionaire holds exclusivity to sell inside that venue. And it partly holds: Nifelar S.A. runs the bar of the state-owned Argentino Hotel; Videst S.A. is a catering firm.",
        "But that moves the question one level up: if the exclusivity comes from the bar concession, how — and with what competition — was each concession awarded? And it does not explain why several suppliers appear in the same period, nor why one bills 4× what others do for the same “unit”."
      ],
      "scatterTag": "The evidence · price per unit",
      "scatterTitle": "The same “unit” ranges from $ 8,333 to $ 211,749",
      "scatterIntro": "Each dot is a contract. The line marks the median ($ 54,645). In red, Código de Barras SRL: it always bills exactly $ 211,749 — almost four times the median, unchanged between 2021 and 2024.",
      "scatterLegendRest": "Other suppliers",
      "scatterLegendCdb": "Código de Barras SRL (flat price)",
      "obsTag": "Observations",
      "obsTitle": "Patterns worth a look",
      "obs": [
        {
          "tag": "Flat price",
          "h": "Almost 4× the median, unchanged for years",
          "p": "Código de Barras SRL billed exactly $ 211,749 per unit in 2021, 2023 and twice in 2024. Not a peso of movement despite inflation."
        },
        {
          "tag": "Closed roster",
          "h": "The same pool across two rubros",
          "p": "Of the 23 courtesy suppliers, 12 also supply the same buyer breakfast/snack line. A stable circle of caterers."
        },
        {
          "tag": "Round sums",
          "h": "Ten amounts are multiples of 50,000",
          "p": "10 of 70 lines close on round figures — $ 300,000, $ 2,100,000, $ 5,100,000 — more a pre-agreed sum than a competed price."
        },
        {
          "tag": "Phantom line",
          "h": "A $ 2.5 M award with zero quantity",
          "p": "Purchase 1219789 (2025) records a line with quantity = 0 carrying a total of $ 2,527,322."
        },
        {
          "tag": "Escalation",
          "h": "One price nearly triples",
          "p": "Naves Cramer went from $ 47,814/unit (2023) to $ 141,667 (May 2026, a $ 5.1 M purchase). Two other purchases of theirs in 2026 are worth $ 64,549 and $ 50,205 per unit."
        },
        {
          "tag": "Blind spot",
          "h": "The statistical detector flags nothing",
          "p": "Of 7,315 price alerts in the base, zero land here: the “UNIT” means nothing physical and the spread buries even the 4× premium."
        }
      ],
      "ledgerTag": "The evidence · ledger",
      "ledgerTitle": "The 70 lines, one by one",
      "ledgerIntro": "Each row links to its record on the site. Highlighted: Código de Barras flat price and the zero-quantity line.",
      "colDate": "Date",
      "colSup": "Supplier",
      "colQty": "Qty",
      "colUnit": "Unit price",
      "colTot": "Total",
      "colMethod": "Method",
      "colFicha": "Record",
      "consultar": "view record",
      "sourcesTitle": "Sources"
    }
  }
} as const

export function invContent(locale: string) {
  return (INV_CONTENT as Record<string, typeof INV_CONTENT.es>)[locale] ?? INV_CONTENT.es
}
