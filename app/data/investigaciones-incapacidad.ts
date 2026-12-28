/**
 * Jubilación por incapacidad y trabajo: datos y texto (es/en) de la investigación.
 *
 * ADVERTENCIAS para quien edite:
 * 1. La jubilación por incapacidad es contributiva. La pensión por invalidez no lo es. El BPS llama
 *    «jubilación por invalidez» a la primera en sus series. El texto usa siempre «jubilación por incapacidad».
 * 2. Las series del BPS cuentan prestaciones, no personas. Las altas son totales del año y el resto, promedios.
 * 3. Ninguna norma leída dice qué hace el BPS con la jubilación de quien vuelve a trabajar. El simulador
 *    SUPONE que no la cobra y lo declara al pie.
 * 4. Los efectos de otros países miden cosas distintas. Ninguno es un pronóstico para Uruguay.
 */
import { type PressSource, pressSourceItem } from '../utils/press-source'

export const IN_MEASURED_ON = '2026-12-28'
export const IN_PATH = '/investigaciones/incapacidad-y-trabajo'

/** Pensión por invalidez vigente (BPS, montos). El ingreso libre son tres pensiones: Ley 17.847, art. 1. */
export const IN_PENSION = 18575
export const IN_INGRESO_LIBRE = IN_PENSION * 3
export const IN_TASA_DESCUENTO = 0.33

/** Importe promedio de 2025, en pesos de diciembre de 2025 (BPS, Boletín Estadístico 2026). */
export const IN_JUBILACION_PROMEDIO = 29815

/**
 * La regla de la pensión por invalidez, aplicada a cualquier prestación.
 * Bajo el ingreso libre no hay descuento. Sobre él se descuenta 33 % del excedente, hasta agotar la prestación.
 */
export function reglaGradual(prestacion: number, salario: number) {
  const descuento = Math.min(prestacion, Math.max(0, salario - IN_INGRESO_LIBRE) * IN_TASA_DESCUENTO)
  return { prestacion: prestacion - descuento, descuento, total: prestacion - descuento + salario }
}

/** Hoy: con salario no hay jubilación. Ver la advertencia 3. */
export function reglaActual(jubilacion: number, salario: number) {
  return salario > 0 ? salario : jubilacion
}

/** BPS, Boletín Estadístico 2026, cuadros de cantidad de prestaciones. */
export interface SerieAnual { year: number, jubilacion: number, altas: number, subsidio: number, pension: number }
export const IN_SERIE: SerieAnual[] = ([
  [1998, 48567, 1367, 865, 42489], [1999, 46289, 656, 1703, 43966], [2000, 43732, 415, 1813, 44762],
  [2001, 42869, 856, 1272, 45673], [2002, 44879, 2221, 1010, 45631], [2003, 44558, 1944, 1203, 46411],
  [2004, 43917, 1916, 1311, 47467], [2005, 43275, 1845, 1243, 48708], [2006, 42815, 1895, 1208, 50583],
  [2007, 42188, 1857, 1205, 52020], [2008, 41737, 2228, 1272, 54042], [2009, 42149, 3157, 1519, 56311],
  [2010, 43611, 4747, 2062, 58559], [2011, 46197, 4919, 2907, 61506], [2012, 48952, 5359, 3699, 62643],
  [2013, 51287, 4992, 4363, 64034], [2014, 53868, 5684, 4474, 64742], [2015, 57540, 6489, 4756, 65421],
  [2016, 60937, 6072, 5188, 65003], [2017, 62891, 3909, 5233, 63574], [2018, 64409, 5365, 4722, 64465],
  [2019, 66452, 4481, 4839, 64972], [2020, 66999, 3144, 4647, 64413], [2021, 66583, 2897, 3517, 62333],
  [2022, 66131, 3824, 2692, 60856], [2023, 66530, 3484, 2538, 61636], [2024, 66651, 3585, 2773, 64692],
  [2025, 66705, 3481, 3278, 68197],
] as const).map(([year, jubilacion, altas, subsidio, pension]) => ({ year, jubilacion, altas, subsidio, pension }))

/** BPS, Comentarios 131, cuadro 1. Excluye las altas sin historia laboral: por eso suma 3.553 y no 3.585. */
export const IN_ALTAS_EDAD = [
  { key: '20-39', n: 108, menor50: true },
  { key: '40-49', n: 341, menor50: true },
  { key: '50-54', n: 540, menor50: false },
  { key: '55-59', n: 819, menor50: false },
  { key: '60-64', n: 1295, menor50: false },
  { key: '65+', n: 450, menor50: false },
]

export const IN_GASTO_2024 = 23040959383

/** ONSC, ingresos de personas con discapacidad al Estado, en %. La base cambió en 2023 (Ley 20.075). */
export const IN_CUOTA_ESTADO: [number, number][] = [
  [2010, 0.40], [2011, 0.65], [2012, 0.40], [2013, 1.26], [2014, 1.04], [2015, 0.33], [2016, 0.66], [2017, 1.30],
  [2018, 1.29], [2019, 1.30], [2020, 0.40], [2021, 0.40], [2022, 0.70], [2023, 0.99], [2024, 0.43], [2025, 0.33],
]
export const IN_CUOTA_QUIEBRE = 2023
export const IN_CUOTA_LEGAL = 4

export type Respuesta = 'si' | 'parcial' | 'no'

/** Descuento por cada 100 de excedente sobre el ingreso libre. */
export const IN_DESCUENTOS = [
  { key: 'dinamarca', pct: 30, uy: false },
  { key: 'uruguay', pct: 33, uy: true },
  { key: 'alemania', pct: 40, uy: false },
  { key: 'suecia', pct: 50, uy: false },
  { key: 'reinoUnido', pct: 55, uy: false },
  { key: 'noruega', pct: 70, uy: false },
]

/** Plazo máximo, en años, para recuperar la prestación sin empezar de cero. */
export const IN_VUELTA = [
  { key: 'noruega', years: 10 },
  { key: 'paisesBajos', years: 5 },
  { key: 'eeuu', years: 5 },
  { key: 'canada', years: 5 },
  { key: 'suiza', years: 3 },
  { key: 'suecia', years: 2 },
]

/**
 * Efecto sobre el trabajo, en puntos porcentuales.
 * `ee` = error estándar publicado. Sin `ee`, no lo leímos y el gráfico no dibuja intervalo.
 */
export interface Efecto { key: string, pp: number, ee?: number }
export const IN_EFECTOS: Efecto[] = [
  { key: 'noruega', pp: 8.7, ee: 3.1 },
  { key: 'belgica', pp: 7.5 },
  { key: 'austria', pp: 6.7, ee: 0.2 },
  { key: 'alberta', pp: 0.8 },
  { key: 'suecia', pp: 0.4, ee: 1.1 },
]

/** Cuántos usaron la regla, en % de quienes podían. */
export const IN_USO = [
  { key: 'bond', pct: 3.6 },
  { key: 'suecia', pct: 3.2 },
  { key: 'suiza', pct: 0.5 },
]

interface Tarjeta { r: Respuesta, chip: string, nombre: string, quien: string, texto: string, norma: string }
interface Dicho { id: string, dicho: string, r: Respuesta, veredicto: string, porque: string }
interface Herramienta { id: string, nombre: string, da: string, alcance: string, r: Respuesta, sirve: string }
interface Grupo { r: Respuesta | 'gradual', titulo: string, paises: { nombre: string, regla: string, uy?: boolean }[] }
interface Propuesta { titulo: string, ley: boolean, cambia: string, norma: string, respaldo: string, riesgo: string }
interface Hito { cuando: string, titulo: string, texto: string }
interface Caso { lugar: string, texto: string }

export interface InText {
  kicker: string
  titulo: string
  bajada: string
  scope: string
  origin: string
  chips: string[]
  respuestas: { titulo: string, dek: string, tarjetas: Tarjeta[], hallazgoKicker: string, hallazgo: string, hiloTitulo: string, hiloAyuda: string, dichos: Dicho[] }
  sim: {
    titulo: string
    dek: string
    jubilacion: string
    salario: string
    noTrabaja: string
    hoy: string
    regla: string
    parteJubilacion: string
    parteSalario: string
    curvaTitulo: string
    curvaAyuda: string
    ejeX: string
    pierde: string
    gana: string
    igual: string
    cero: string
    supuesto: string
  }
  cifras: {
    titulo: string
    dek: string
    tJub: string
    tJubSub: string
    tAltas: string
    tAltasSub: string
    tAltasSerie: string
    tMenos60: string
    tMenos60Sub: string
    tGasto: string
    tGastoSub: string
    stockTitulo: string
    stockAyuda: string
    altasTitulo: string
    altasAyuda: string
    edadTitulo: string
    edadAyuda: string
    edadLeyenda: [string, string]
    lectura: string
  }
  herramientas: { titulo: string, dek: string, filas: Herramienta[], fuente: string, cuotaTitulo: string, cuotaAyuda: string, cuotaAntes: string, cuotaDespues: string, cuotaLey: string }
  mundo: { titulo: string, dek: string, grupos: Grupo[], descTitulo: string, descAyuda: string, vueltaTitulo: string, vueltaAyuda: string, paises: Record<string, string>, colombiaKicker: string, colombia: string }
  evidencia: {
    titulo: string
    dek: string
    chartTitulo: string
    chartAyuda: string
    leyendaIntervalo: string
    efectos: Record<string, { nombre: string, sub: string }>
    usoTitulo: string
    usoAyuda: string
    uso: Record<string, string>
    funcionoTitulo: string
    funciono: Caso[]
    falloTitulo: string
    fallo: Caso[]
    lecturaKicker: string
    lectura: string[]
  }
  propuestas: { titulo: string, dek: string, sinLey: string, conLey: string, filas: [string, string, string, string], items: Propuesta[] }
  linea: { titulo: string, dek: string, hitos: Hito[] }
  hoy: { titulo: string, dek: string, pasos: { t: string, d: string }[] }
  huecos: { titulo: string, dek: string, items: string[] }
  leak: string[]
  fuentesTitulo: string
  fuentes: [string, string, string, string]
}

const ES: InText = {
  kicker: 'Seguridad social · Trabajo y discapacidad',
  titulo: 'Jubilación por incapacidad: cobrar o trabajar',
  bajada: 'Con la pensión por invalidez se puede trabajar y cobrar. Con la jubilación por incapacidad, no. Medimos la diferencia y vimos qué funcionó en otros países.',
  scope: 'Uruguay y 18 países',
  origin: 'Origen: una consulta en r/uruguay',
  chips: ['Leyes leídas en IMPO', 'Series del BPS 1998–2025', 'Estudios con grupo de control'],
  respuestas: {
    titulo: '¿Puedo cobrar y trabajar? Depende de cómo se llame tu prestación',
    dek: 'Cuatro prestaciones, cuatro respuestas.',
    tarjetas: [
      { r: 'no', chip: 'No', nombre: 'Jubilación por incapacidad', quien: 'Aportaste y tenés incapacidad total', texto: 'El BPS la declara «incompatible con cualquier actividad». El MIDES dice que para trabajar hay que renunciar a ella.', norma: 'Ley 20.130, art. 196 A' },
      { r: 'parcial', chip: 'Sí, en otra tarea', nombre: 'Subsidio transitorio por incapacidad parcial', quien: 'No podés hacer tu trabajo habitual', texto: 'Permite una actividad distinta de la que lo originó. Dura 3 años como máximo.', norma: 'Decreto 125/996, art. 18' },
      { r: 'si', chip: 'Sí, con descuento gradual', nombre: 'Pensión por invalidez', quien: 'No tenés recursos y tenés incapacidad total', texto: 'Se cobra entera hasta $ 55.725 de ingreso. Después se descuenta 33 % del excedente.', norma: 'Ley 17.847, art. 1' },
      { r: 'si', chip: 'Sí', nombre: 'Jubilación común', quien: 'Te jubilaste por edad en industria, comercio, campo o servicio doméstico', texto: 'Permite un trabajo nuevo, incluso en el mismo sector.', norma: 'Ley 15.800, art. 28' },
    ],
    hallazgoKicker: 'La paradoja',
    hallazgo: 'La pensión y la jubilación exigen lo mismo: incapacidad total. La pensión no pide aportes y deja trabajar. La jubilación los pide y no deja.',
    hiloTitulo: 'Qué era cierto en el hilo',
    hiloAyuda: 'Comentarios de r/uruguay, comparados con la norma.',
    dichos: [
      { id: 'a', dicho: 'Existe un subsidio por incapacidad parcial', r: 'si', veredicto: 'Cierto', porque: 'Es otra prestación. Se pide antes de la jubilación por incapacidad.' },
      { id: 'b', dicho: 'Se puede trabajar en otro rubro', r: 'parcial', veredicto: 'A medias', porque: 'Vale para el subsidio. Para la jubilación por incapacidad, no.' },
      { id: 'c', dicho: 'Se consigue después de 3 años de licencia', r: 'no', veredicto: 'Falso', porque: 'Tres años es la duración máxima del subsidio (Ley 20.130, art. 49).' },
      { id: 'd', dicho: 'Hay un proyecto para cambiarlo', r: 'parcial', veredicto: 'A medias', porque: 'Diputados votó la idea en 2023 y la rechazó. No encontramos un proyecto en trámite.' },
    ],
  },
  sim: {
    titulo: 'Probalo con tus números',
    dek: 'Mové los dos controles. El gráfico compara la regla de hoy con la que ya tiene la pensión por invalidez.',
    jubilacion: 'Tu jubilación por mes',
    salario: 'Lo que ganarías por mes',
    noTrabaja: 'Si no trabajás',
    hoy: 'Si trabajás, con la regla de hoy',
    regla: 'Si trabajás, con la regla de la pensión',
    parteJubilacion: 'Jubilación',
    parteSalario: 'Salario',
    curvaTitulo: 'Ingreso total según lo que ganás',
    curvaAyuda: 'La línea vertical marca tu salario.',
    ejeX: 'Salario por mes',
    pierde: 'Con la regla de hoy, trabajar te deja {x} menos por mes.',
    gana: 'Con la regla de hoy, trabajar te deja {x} más por mes.',
    igual: 'Con la regla de hoy, trabajar te deja lo mismo.',
    cero: 'Subí el salario para ver qué pasa cuando trabajás.',
    supuesto: 'Cálculo propio, sin impuestos ni aportes. Supone que quien trabaja deja de cobrar la jubilación, porque el MIDES pide renunciar a ella. Ninguna norma que leímos fija ese paso.',
  },
  cifras: {
    titulo: 'Cuántas personas toca',
    dek: 'El BPS cuenta prestaciones, no personas.',
    tJub: 'Jubilaciones por incapacidad', tJubSub: 'Promedio 2025. Son 13,2 % de las jubilaciones del BPS.',
    tAltas: 'Altas en 2025', tAltasSub: 'Eran 6.489 en 2015.', tAltasSerie: 'Altas',
    tMenos60: 'De las altas de 2024, con menos de 60 años', tMenos60Sub: '1.808 de 3.553.',
    tGasto: 'Gasto anual', tGastoSub: '2024, en pesos constantes de ese año. Fuente: BPS, Comentarios 130.',
    stockTitulo: 'Jubilaciones por incapacidad que se pagan', stockAyuda: 'Promedio anual, 1998–2025. Fuente: BPS, Boletín Estadístico 2026.',
    altasTitulo: 'Jubilaciones por incapacidad nuevas en cada año', altasAyuda: 'Altas, 1998–2025. Fuente: BPS, Boletín Estadístico 2026.',
    edadTitulo: 'A qué edad se otorgan', edadAyuda: 'Altas de 2024. Son 3.553 y no 3.585, porque el cuadro excluye las altas sin historia laboral. Fuente: BPS, Comentarios 131.',
    edadLeyenda: ['Menos de 50 años', '50 años o más'],
    lectura: 'Sólo 12,6 % de las altas de 2024 tenía menos de 50 años. El dato importa: en Noruega el descuento gradual funcionó por debajo de los 50 y no por encima.',
  },
  herramientas: {
    titulo: 'Qué ofrece el Estado, y a quién le sirve',
    dek: 'Casi todas exigen trabajar. El ícono dice si le sirve a quien ya cobra jubilación por incapacidad.',
    filas: [
      { id: 'stip', nombre: 'Subsidio transitorio', da: 'Ingreso por hasta 3 años y permiso para otra tarea', alcance: '3.278 en 2025', r: 'no', sirve: 'No. Es anterior a la jubilación' },
      { id: 'recon', nombre: 'Reconversión laboral, BPS e INEFOP', da: 'Evaluación y curso', alcance: '107 en cursos en 2024', r: 'no', sirve: 'No. Es para activos de hasta 58 años' },
      { id: 'ley20506', nombre: 'Subsidio al empleo, Ley 20.506', da: 'Hasta 80 % del salario para la empresa', alcance: 'Se reglamentó en noviembre de 2026', r: 'no', sirve: 'No. Protege la pensión y no nombra la jubilación' },
      { id: 'priv', nombre: 'Cuota de 4 % en empresas, Ley 19.691', da: 'Puestos reservados', alcance: '39 puestos declarados con el código de la ley en 2024', r: 'no', sirve: 'No, si querés seguir cobrando' },
      { id: 'est', nombre: 'Cuota de 4 % en el Estado, Ley 18.651', da: 'Puestos reservados', alcance: '56 ingresos en 2025, de 735 que pedía la cuota', r: 'no', sirve: 'No, si querés seguir cobrando' },
      { id: 'bse', nombre: 'Renta del BSE, Ley 16.074', da: 'Renta por el salario perdido y derecho a pedir un cargo compatible', alcance: 'Sin cifra publicada', r: 'parcial', sirve: 'Sólo por accidente o enfermedad del trabajo' },
      { id: 'reg', nombre: 'Registro Nacional, MIDES', da: 'Certificado para las cuotas', alcance: 'Sin total actual publicado', r: 'parcial', sirve: 'Podés inscribirte. No te habilita a sumar ingresos' },
    ],
    fuente: 'Fuentes: BPS, Boletín Estadístico 2026 y Comentarios 130. ONSC, informe de 2025. Normas citadas en cada fila.',
    cuotaTitulo: 'En 16 años, el Estado no llegó a su propia cuota',
    cuotaAyuda: 'Personas con discapacidad entre los ingresos al Estado, en %. La base de cálculo cambió en 2023. Fuente: ONSC.',
    cuotaAntes: 'Sobre vacantes, hasta 2022', cuotaDespues: 'Sobre puestos a llenar, desde 2023', cuotaLey: 'Lo que pide la ley',
  },
  mundo: {
    titulo: 'Cómo lo resuelven otros países',
    dek: 'Hay cuatro modelos. Uruguay usa dos a la vez.',
    grupos: [
      { r: 'si', titulo: 'Se suma, sin tope', paises: [
        { nombre: 'Chile, pensión AFP', regla: 'Sin incompatibilidad legal, con invalidez parcial o total' },
        { nombre: 'Colombia', regla: 'El empleo no quita ni suspende la pensión. Hay revisión médica cada 3 años' },
      ] },
      { r: 'gradual', titulo: 'Se suma, con descuento gradual', paises: [
        { nombre: 'Uruguay, pensión por invalidez', regla: 'Libre hasta 3 pensiones, después −33 %', uy: true },
        { nombre: 'Dinamarca', regla: 'Libre hasta 94.100 coronas al año, después −30 %' },
        { nombre: 'Alemania', regla: 'Libre hasta € 20.763,75 al año, después −40 %. Menos de 3 horas por día' },
        { nombre: 'Noruega', regla: 'Libre hasta 136.549 coronas al año tras 24 meses, después −70 % como máximo' },
      ] },
      { r: 'parcial', titulo: 'Se suma hasta un tope, y ahí se corta', paises: [
        { nombre: 'Estados Unidos', regla: '9 meses de prueba. Después, hasta US$ 1.690 por mes' },
        { nombre: 'Finlandia', regla: 'Hasta 40 % del ingreso previo. Un proyecto suaviza el corte desde 2028' },
        { nombre: 'Reino Unido, ESA', regla: 'Hasta £ 203,50 por semana y menos de 16 horas' },
        { nombre: 'Argentina, pensión no contributiva', regla: 'Hasta 2 salarios mínimos. Al bajar del tope, se puede pedir la vuelta' },
      ] },
      { r: 'no', titulo: 'No se suma', paises: [
        { nombre: 'Uruguay, jubilación por incapacidad', regla: 'Incompatible con cualquier actividad', uy: true },
        { nombre: 'Brasil, jubilación por invalidez', regla: 'Se cancela al volver al trabajo' },
        { nombre: 'Argentina, retiro por invalidez', regla: 'Incompatible con el empleo dependiente' },
        { nombre: 'España, incapacidad absoluta', regla: 'Se suspende durante el trabajo y se reanuda al cesar' },
      ] },
    ],
    descTitulo: 'Cuánto se descuenta de cada 100 que pasan el ingreso libre',
    descAyuda: 'Suecia aplica la regla a prestaciones anteriores a julio de 2008. Noruega figura con su valor máximo. El dato británico es de Universal Credit. Fuente: la norma o el organismo de cada país.',
    vueltaTitulo: 'Años para volver a la prestación si el trabajo no funciona',
    vueltaAyuda: 'Plazo máximo, con condiciones distintas en cada país. En Uruguay no encontramos una regla escrita. Fuente: el organismo de cada país.',
    paises: { dinamarca: 'Dinamarca', uruguay: 'Uruguay, pensión por invalidez', alemania: 'Alemania', suecia: 'Suecia', reinoUnido: 'Reino Unido', noruega: 'Noruega', paisesBajos: 'Países Bajos', eeuu: 'Estados Unidos', canada: 'Canadá', suiza: 'Suiza' },
    colombiaKicker: 'Corte Constitucional de Colombia, sentencia C-072 de 2003',
    colombia: 'Si trabajar suspendiera la pensión, la persona «preferiría no aceptar el trabajo».',
  },
  evidencia: {
    titulo: '¿Funciona? A veces, y poco',
    dek: 'Estos estudios comparan a quienes tuvieron la regla nueva con quienes no.',
    chartTitulo: 'Cuánta gente más trabaja',
    chartAyuda: 'Efecto en puntos porcentuales. Cada estudio define «trabajar» a su manera. Fuentes: Kostøl y Mogstad, Journal of Health Economics, Ruh y Staubli, Zaresani y Olivo-Villabrille, Andersson.',
    leyendaIntervalo: 'Intervalo de 95 %, donde leímos el error estándar',
    efectos: {
      noruega: { nombre: 'Noruega, 2005', sub: 'Ganan más que el ingreso libre. 18 a 49 años, a los 3 años' },
      belgica: { nombre: 'Bélgica, 2024', sub: 'Con preparador. Salud mental, 600 personas por sorteo' },
      austria: { nombre: 'Austria, 1993', sub: 'Primeros 6 meses sin límite de ingreso' },
      alberta: { nombre: 'Alberta (Canadá), 2012', sub: 'El ingreso laboral subió 12 %' },
      suecia: { nombre: 'Suecia, 2009', sub: 'Efecto no distinguible de cero' },
    },
    usoTitulo: 'Cuántos usaron la regla nueva',
    usoAyuda: 'Porcentaje de quienes podían usarla. Son programas distintos. Fuentes: Abt Associates, Försäkringskassan, Bütler y otros.',
    uso: { bond: 'Estados Unidos, BOND', suecia: 'Suecia, 2023', suiza: 'Suiza, premio en efectivo' },
    funcionoTitulo: 'Dónde funcionó',
    funciono: [
      { lugar: 'Noruega', texto: 'Cambió el corte por un descuento gradual. El costo del programa bajó entre 3,5 % y 5 %.' },
      { lugar: 'Bélgica', texto: 'Sumó un preparador laboral al permiso de trabajar y cobrar. La prestación pagada bajó 9,5 %.' },
      { lugar: 'Austria', texto: 'Quitó el límite de ingreso en los primeros seis meses. Antes de la reforma trabajaba 2,3 %.' },
    ],
    falloTitulo: 'Dónde falló',
    fallo: [
      { lugar: 'Estados Unidos', texto: 'Sorteó un descuento de 50 % entre 968.530 personas. El ingreso laboral no cambió y el gasto subió 1 %.' },
      { lugar: 'Suiza', texto: 'Ofreció hasta 72.000 francos por trabajar más y cobrar menos prestación. Aceptó 0,5 %.' },
      { lugar: 'Hungría', texto: 'Reevaluó en masa. De quienes salieron, 36 % quedó sin trabajo y sin prestación.' },
    ],
    lecturaKicker: 'Qué concluimos',
    lectura: [
      'El permiso de trabajar no alcanza por sí solo. En Noruega el efecto aparece en menores de 50 años. En Bélgica hubo un preparador.',
      'Noruega no halló efecto entre los 50 y los 61 años. En Uruguay, 87,4 % de las altas de 2024 tenía 50 años o más.',
      'El argumento más firme para cambiar la ley uruguaya es la igualdad de trato. El efecto sobre el empleo sería, según esta evidencia, chico.',
    ],
  },
  propuestas: {
    titulo: 'Cinco mejoras, de la más fácil a la más difícil',
    dek: 'Son propuestas nuestras. Cada una dice qué caso la respalda y qué puede salir mal.',
    sinLey: 'Sin ley nueva', conLey: 'Necesita ley',
    filas: ['Qué cambia', 'Norma', 'Respaldo', 'Riesgo'],
    items: [
      { titulo: 'Informar lo que ya se puede', ley: false, cambia: 'El BPS avisa que el subsidio transitorio permite otra actividad. Publica también cuántas personas vuelven a trabajar.', norma: 'Decreto 125/996, art. 18. Ya rige.', respaldo: 'La página del BPS sobre el subsidio no menciona ese permiso.', riesgo: 'No cambia nada para quien ya se jubiló.' },
      { titulo: 'Probar con un preparador laboral', ley: false, cambia: 'Un piloto por sorteo acompaña a personas con pensión por invalidez o subsidio, que ya pueden trabajar.', norma: 'Ninguna que cambiar.', respaldo: 'Bélgica: 7,5 puntos más de personas que trabajan y cobran.', riesgo: 'El estudio belga cubrió salud mental. En otras causas los efectos medidos son menores.' },
      { titulo: 'Usar la misma regla para las dos prestaciones', ley: true, cambia: 'La jubilación por incapacidad toma la regla de la pensión: ingreso libre y descuento de 33 % del excedente.', norma: 'Ley 20.130, art. 196 A. Acto Institucional 9, art. 74.', respaldo: 'Noruega: 8,7 puntos más de personas que superan el ingreso libre, entre los menores de 50. El costo bajó.', riesgo: 'Un modelo para Austria prevé más solicitudes. Conviene empezar por quienes ya cobran y medir las altas.' },
      { titulo: 'Escribir el derecho a volver', ley: true, cambia: 'Si el trabajo no funciona, la jubilación se reanuda sin trámite nuevo. Trabajar no dispara una revisión por sí solo.', norma: 'Regla nueva, junto con la mejora 3.', respaldo: 'Noruega da hasta 10 años. En Reino Unido, 50 % de quienes no trabajan y no lo descartan teme no recuperar la prestación.', riesgo: 'Solo no alcanza: en Canadá y Finlandia no subió el empleo promedio.' },
      { titulo: 'Cubrir el día después del tercer año', ley: true, cambia: 'Una prestación parcial permanente cubre a quien agota el subsidio y sigue con incapacidad parcial.', norma: 'Ley 20.130, art. 49.', respaldo: 'Suiza y Suecia tienen grados parciales. En Suecia trabaja 72 % de quienes cobran una parcial.', riesgo: 'La OCDE advierte que puede financiar el paso de jornada completa a media jornada.' },
    ],
  },
  linea: {
    titulo: 'Cuarenta y siete años de la misma prohibición',
    dek: 'La regla cambió para casi todos, menos para la jubilación por incapacidad.',
    hitos: [
      { cuando: '1979', titulo: 'Nace la prohibición', texto: 'El Acto Institucional 9 impide sumar la jubilación por incapacidad y cualquier remuneración.' },
      { cuando: '1996', titulo: 'El subsidio se abre', texto: 'El Decreto 125/996 permite otra actividad a quien cobra el subsidio transitorio.' },
      { cuando: '2000', titulo: 'La pensión se abre', texto: 'La Ley 17.266 permite trabajar a quien cobra la pensión por invalidez.' },
      { cuando: 'Abril de 2023', titulo: 'Diputados vota que no', texto: 'Un artículo pedía una jubilación parcial compatible con el trabajo. Tuvo 42 votos en 97.' },
      { cuando: 'Mayo de 2023', titulo: 'La reforma mantiene la regla', texto: 'La Ley 20.130 repite la prohibición en el artículo 196.' },
      { cuando: 'Abril de 2026', titulo: 'El Diálogo Social lo recomienda', texto: 'El informe final pide estudiar «alternativas que habiliten la compatibilidad de la actividad».' },
      { cuando: 'Agosto de 2026', titulo: 'La Policía lo obtiene', texto: 'El Decreto 220/026 permite otra actividad con el subsidio policial, salvo tareas de seguridad.' },
      { cuando: 'Octubre de 2026', titulo: 'El proyecto nuevo no lo incluye', texto: 'El Poder Ejecutivo envía cambios jubilatorios. La prohibición del artículo 196 A sigue igual.' },
    ],
  },
  hoy: {
    titulo: 'Si es tu caso, antes de aceptar un trabajo',
    dek: 'Esto es información general. No es asesoramiento legal.',
    pasos: [
      { t: 'Mirá el nombre exacto de tu prestación', d: 'Las reglas cambian con el nombre.' },
      { t: 'Preguntá al BPS por escrito', d: 'El MIDES dice que hay que renunciar a la jubilación. Preguntá si después la podés recuperar.' },
      { t: 'No empieces antes de la respuesta', d: 'El BPS hace controles de incompatibilidad sobre esta jubilación.' },
      { t: 'Si todavía no te jubilaste, preguntá por el subsidio', d: 'Es la prestación que permite otra actividad. Dura 3 años como máximo.' },
    ],
  },
  huecos: {
    titulo: 'Lo que no sabemos',
    dek: 'Buscamos estos datos y no los encontramos publicados.',
    items: [
      'Qué hace el BPS con la jubilación de quien vuelve a trabajar: suspensión, baja o devolución.',
      'Si se puede recuperar la jubilación por incapacidad después de renunciar a ella.',
      'Cuántas personas agotan el subsidio y quedan sin jubilación y sin trabajo.',
      'Las causas médicas de las altas y cuántas solicitudes se rechazan.',
      'Si el BPS aplica igual el artículo 18 del Decreto 125/996 desde la reforma de 2023.',
      'Si hay otro proyecto en el Parlamento. No usamos su sistema de seguimiento de trámites.',
    ],
  },
  leak: [
    'La jubilación por incapacidad es incompatible con cualquier actividad (BPS y Ley 20.130, art. 196 A)',
    'La pensión por invalidez permite trabajar desde 2000 y descuenta 33 % sobre $ 55.725',
    'Buscamos: cuántas personas agotan el subsidio de 3 años y quedan sin cobertura',
  ],
  fuentesTitulo: 'Fuentes',
  fuentes: ['Norma uruguaya', 'Cifras de Uruguay', 'Reglas de otros países', 'Estudios de efecto'],
}

const EN: InText = {
  kicker: 'Social security · Work and disability',
  titulo: 'Disability retirement in Uruguay: collect or work',
  bajada: 'With the disability pension you can work and collect. With disability retirement you cannot. We measured the gap and looked at what worked elsewhere.',
  scope: 'Uruguay and 18 countries',
  origin: 'Origin: a question on r/uruguay',
  chips: ['Laws read on IMPO', 'BPS series 1998–2025', 'Studies with a control group'],
  respuestas: {
    titulo: 'Can I collect and work? It depends on the name of your benefit',
    dek: 'Four benefits, four answers.',
    tarjetas: [
      { r: 'no', chip: 'No', nombre: 'Disability retirement', quien: 'You paid contributions and have a total incapacity', texto: 'The social security bank (BPS) calls it “incompatible with any activity”. The social ministry (MIDES) says you must give it up to work.', norma: 'Law 20.130, art. 196 A' },
      { r: 'parcial', chip: 'Yes, in another job', nombre: 'Temporary partial incapacity allowance', quien: 'You cannot do your usual job', texto: 'It allows an activity other than the one that caused it. It lasts 3 years at most.', norma: 'Decree 125/996, art. 18' },
      { r: 'si', chip: 'Yes, with a gradual cut', nombre: 'Disability pension', quien: 'You have no means and a total incapacity', texto: 'It is paid in full up to $ 55,725 of income. Above that, 33% of the excess is deducted.', norma: 'Law 17.847, art. 1' },
      { r: 'si', chip: 'Yes', nombre: 'Ordinary retirement', quien: 'You retired by age in industry, trade, farming or domestic service', texto: 'It allows a new job, even in the same sector.', norma: 'Law 15.800, art. 28' },
    ],
    hallazgoKicker: 'The paradox',
    hallazgo: 'The pension and the retirement ask for the same thing: total incapacity. The pension needs no contributions and allows work. The retirement needs them and does not.',
    hiloTitulo: 'What was true in the thread',
    hiloAyuda: 'Comments on r/uruguay, checked against the law.',
    dichos: [
      { id: 'a', dicho: 'There is an allowance for partial incapacity', r: 'si', veredicto: 'True', porque: 'It is another benefit. You apply before disability retirement.' },
      { id: 'b', dicho: 'You can work in another field', r: 'parcial', veredicto: 'Half true', porque: 'It holds for the allowance. It does not hold for disability retirement.' },
      { id: 'c', dicho: 'You get it after 3 years of sick leave', r: 'no', veredicto: 'False', porque: 'Three years is the maximum length of the allowance (Law 20.130, art. 49).' },
      { id: 'd', dicho: 'There is a bill to change it', r: 'parcial', veredicto: 'Half true', porque: 'The lower house voted on the idea in 2023 and rejected it. We found no bill under way.' },
    ],
  },
  sim: {
    titulo: 'Try it with your own numbers',
    dek: 'Move the two sliders. The chart compares today’s rule with the one the disability pension already has.',
    jubilacion: 'Your retirement income per month',
    salario: 'What you would earn per month',
    noTrabaja: 'If you do not work',
    hoy: 'If you work, under today’s rule',
    regla: 'If you work, under the pension rule',
    parteJubilacion: 'Retirement',
    parteSalario: 'Wage',
    curvaTitulo: 'Total income by what you earn',
    curvaAyuda: 'The vertical line marks your wage.',
    ejeX: 'Wage per month',
    pierde: 'Under today’s rule, working leaves you {x} less per month.',
    gana: 'Under today’s rule, working leaves you {x} more per month.',
    igual: 'Under today’s rule, working leaves you the same.',
    cero: 'Raise the wage to see what happens when you work.',
    supuesto: 'Our own calculation, before tax and contributions. It assumes that a person who works stops collecting the retirement, because MIDES asks to give it up. No rule we read sets out that step.',
  },
  cifras: {
    titulo: 'How many people it affects',
    dek: 'The BPS counts benefits, not people.',
    tJub: 'Disability retirements', tJubSub: '2025 average. They are 13.2% of BPS retirements.',
    tAltas: 'New ones in 2025', tAltasSub: 'There were 6,489 in 2015.', tAltasSerie: 'New awards',
    tMenos60: 'Of the new ones in 2024, under 60 years old', tMenos60Sub: '1,808 of 3,553.',
    tGasto: 'Yearly spending', tGastoSub: '2024, in constant pesos of that year. Source: BPS, Comentarios 130.',
    stockTitulo: 'Disability retirements being paid', stockAyuda: 'Yearly average, 1998–2025. Source: BPS, Statistical Bulletin 2026.',
    altasTitulo: 'New disability retirements each year', altasAyuda: 'New awards, 1998–2025. Source: BPS, Statistical Bulletin 2026.',
    edadTitulo: 'The age at which they are granted', edadAyuda: 'New awards of 2024. They are 3,553 and not 3,585, because the table leaves out awards with no work history. Source: BPS, Comentarios 131.',
    edadLeyenda: ['Under 50', '50 or over'],
    lectura: 'Only 12.6% of the new awards of 2024 went to people under 50. This matters: in Norway the gradual cut worked below 50 and did not work above.',
  },
  herramientas: {
    titulo: 'What the State offers, and who can use it',
    dek: 'Almost all of them require work. The icon says whether it helps a person who already collects disability retirement.',
    filas: [
      { id: 'stip', nombre: 'Temporary allowance', da: 'Income for up to 3 years and permission to do another job', alcance: '3,278 in 2025', r: 'no', sirve: 'No. It comes before retirement' },
      { id: 'recon', nombre: 'Job retraining, BPS and INEFOP', da: 'Assessment and course', alcance: '107 in courses in 2024', r: 'no', sirve: 'No. It is for active workers up to 58' },
      { id: 'ley20506', nombre: 'Hiring subsidy, Law 20.506', da: 'Up to 80% of the wage for the company', alcance: 'Regulated in November 2026', r: 'no', sirve: 'No. It protects the pension and does not name the retirement' },
      { id: 'priv', nombre: '4% quota in companies, Law 19.691', da: 'Reserved jobs', alcance: '39 jobs declared under the law’s code in 2024', r: 'no', sirve: 'No, if you want to keep collecting' },
      { id: 'est', nombre: '4% quota in the State, Law 18.651', da: 'Reserved jobs', alcance: '56 hires in 2025, of 735 the quota asked for', r: 'no', sirve: 'No, if you want to keep collecting' },
      { id: 'bse', nombre: 'State insurer (BSE) annuity, Law 16.074', da: 'An annuity for the lost wage and the right to ask for a suitable job', alcance: 'No published figure', r: 'parcial', sirve: 'Only for work accidents or illnesses' },
      { id: 'reg', nombre: 'National Registry, MIDES', da: 'Certificate for the quotas', alcance: 'No current total published', r: 'parcial', sirve: 'You can register. It does not let you add incomes' },
    ],
    fuente: 'Sources: BPS, Statistical Bulletin 2026 and Comentarios 130. ONSC, 2025 report. Laws named in each row.',
    cuotaTitulo: 'In 16 years the State did not meet its own quota',
    cuotaAyuda: 'People with disabilities among State hires, in %. The basis of calculation changed in 2023. Source: ONSC.',
    cuotaAntes: 'Of vacancies, until 2022', cuotaDespues: 'Of posts to fill, from 2023', cuotaLey: 'What the law asks for',
  },
  mundo: {
    titulo: 'How other countries solve it',
    dek: 'There are four models. Uruguay uses two at once.',
    grupos: [
      { r: 'si', titulo: 'They add up, with no cap', paises: [
        { nombre: 'Chile, AFP pension', regla: 'No legal incompatibility, with partial or total disability' },
        { nombre: 'Colombia', regla: 'A job does not remove or suspend the pension. There is a medical review every 3 years' },
      ] },
      { r: 'gradual', titulo: 'They add up, with a gradual cut', paises: [
        { nombre: 'Uruguay, disability pension', regla: 'Free up to 3 pensions, then −33%', uy: true },
        { nombre: 'Denmark', regla: 'Free up to 94,100 kroner a year, then −30%' },
        { nombre: 'Germany', regla: 'Free up to €20,763.75 a year, then −40%. Under 3 hours a day' },
        { nombre: 'Norway', regla: 'Free up to 136,549 kroner a year after 24 months, then −70% at most' },
      ] },
      { r: 'parcial', titulo: 'They add up to a cap, and then stop', paises: [
        { nombre: 'United States', regla: 'A 9-month trial. Then, up to US$ 1,690 per month' },
        { nombre: 'Finland', regla: 'Up to 40% of previous income. A bill softens the stop from 2028' },
        { nombre: 'United Kingdom, ESA', regla: 'Up to £203.50 per week and under 16 hours' },
        { nombre: 'Argentina, non-contributory pension', regla: 'Up to 2 minimum wages. Below the cap, you can ask for it back' },
      ] },
      { r: 'no', titulo: 'They do not add up', paises: [
        { nombre: 'Uruguay, disability retirement', regla: 'Incompatible with any activity', uy: true },
        { nombre: 'Brazil, disability retirement', regla: 'Cancelled on return to work' },
        { nombre: 'Argentina, disability retirement', regla: 'Incompatible with employment' },
        { nombre: 'Spain, absolute incapacity', regla: 'Suspended during the job and resumed when it ends' },
      ] },
    ],
    descTitulo: 'How much is deducted from every 100 above the free income',
    descAyuda: 'Sweden applies the rule to benefits granted before July 2008. Norway is shown at its maximum. The British figure is for Universal Credit. Source: the law or agency of each country.',
    vueltaTitulo: 'Years to return to the benefit if the job does not work out',
    vueltaAyuda: 'Maximum period, with different conditions in each country. In Uruguay we found no written rule. Source: the agency of each country.',
    paises: { dinamarca: 'Denmark', uruguay: 'Uruguay, disability pension', alemania: 'Germany', suecia: 'Sweden', reinoUnido: 'United Kingdom', noruega: 'Norway', paisesBajos: 'Netherlands', eeuu: 'United States', canada: 'Canada', suiza: 'Switzerland' },
    colombiaKicker: 'Constitutional Court of Colombia, ruling C-072 of 2003 (our translation)',
    colombia: 'If work suspended the pension, the person “would prefer not to accept the job”.',
  },
  evidencia: {
    titulo: 'Does it work? Sometimes, and not much',
    dek: 'These studies compare people who had the new rule with people who did not.',
    chartTitulo: 'How many more people work',
    chartAyuda: 'Effect in percentage points. Each study defines “work” in its own way. Sources: Kostøl and Mogstad, Journal of Health Economics, Ruh and Staubli, Zaresani and Olivo-Villabrille, Andersson.',
    leyendaIntervalo: '95% interval, where we read the standard error',
    efectos: {
      noruega: { nombre: 'Norway, 2005', sub: 'Earn above the free income. Ages 18 to 49, after 3 years' },
      belgica: { nombre: 'Belgium, 2024', sub: 'With a job coach. Mental health, 600 people by lottery' },
      austria: { nombre: 'Austria, 1993', sub: 'First 6 months with no income limit' },
      alberta: { nombre: 'Alberta (Canada), 2012', sub: 'Work income rose 12%' },
      suecia: { nombre: 'Sweden, 2009', sub: 'Effect not distinguishable from zero' },
    },
    usoTitulo: 'How many used the new rule',
    usoAyuda: 'Share of those who could use it. The programmes differ. Sources: Abt Associates, Försäkringskassan, Bütler and others.',
    uso: { bond: 'United States, BOND', suecia: 'Sweden, 2023', suiza: 'Switzerland, cash reward' },
    funcionoTitulo: 'Where it worked',
    funciono: [
      { lugar: 'Norway', texto: 'It replaced the hard stop with a gradual cut. The cost of the programme fell between 3.5% and 5%.' },
      { lugar: 'Belgium', texto: 'It added a job coach to the permission to work and collect. The benefit paid fell 9.5%.' },
      { lugar: 'Austria', texto: 'It removed the income limit for the first six months. Before the reform 2.3% worked.' },
    ],
    falloTitulo: 'Where it failed',
    fallo: [
      { lugar: 'United States', texto: 'It assigned a 50% cut by lottery among 968,530 people. Work income did not change and spending rose 1%.' },
      { lugar: 'Switzerland', texto: 'It offered up to 72,000 francs to work more and collect less. 0.5% accepted.' },
      { lugar: 'Hungary', texto: 'It reassessed people en masse. Of those who left, 36% had no job and no benefit.' },
    ],
    lecturaKicker: 'What we conclude',
    lectura: [
      'Permission to work is not enough on its own. In Norway the effect appears in people under 50. In Belgium there was a job coach.',
      'Norway found no effect between ages 50 and 61. In Uruguay, 87.4% of the new awards of 2024 went to people of 50 or over.',
      'The firmest argument to change the Uruguayan law is equal treatment. On this evidence, the effect on employment would be small.',
    ],
  },
  propuestas: {
    titulo: 'Five improvements, from easiest to hardest',
    dek: 'These proposals are ours. Each one states the case behind it and what can go wrong.',
    sinLey: 'No new law', conLey: 'Needs a law',
    filas: ['What changes', 'Rule', 'Evidence', 'Risk'],
    items: [
      { titulo: 'Tell people what is already allowed', ley: false, cambia: 'The BPS states that the temporary allowance permits another activity. It also publishes how many people return to work.', norma: 'Decree 125/996, art. 18. Already in force.', respaldo: 'The BPS page on the allowance does not mention that permission.', riesgo: 'It changes nothing for people who already retired.' },
      { titulo: 'Test a job coach', ley: false, cambia: 'A pilot by lottery supports people with the disability pension or the allowance, who can already work.', norma: 'None to change.', respaldo: 'Belgium: 7.5 points more people who work and collect.', riesgo: 'The Belgian study covered mental health. For other causes the measured effects are smaller.' },
      { titulo: 'Use one rule for both benefits', ley: true, cambia: 'Disability retirement takes the pension rule: a free income and a cut of 33% of the excess.', norma: 'Law 20.130, art. 196 A. Institutional Act 9, art. 74.', respaldo: 'Norway: 8.7 points more people who earn above the free income, under age 50. The cost fell.', riesgo: 'A model for Austria predicts more claims. It is safer to start with current recipients and measure new awards.' },
      { titulo: 'Write down the right to return', ley: true, cambia: 'If the job does not work out, the retirement resumes with no new claim. Work alone does not trigger a review.', norma: 'A new rule, together with improvement 3.', respaldo: 'Norway gives up to 10 years. In the United Kingdom, 50% of those out of work who do not rule it out fear not getting the benefit back.', riesgo: 'It is not enough alone: in Canada and Finland average employment did not rise.' },
      { titulo: 'Cover the day after the third year', ley: true, cambia: 'A permanent partial benefit covers people who exhaust the allowance and still have a partial incapacity.', norma: 'Law 20.130, art. 49.', respaldo: 'Switzerland and Sweden have partial grades. In Sweden 72% of people with a partial one work.', riesgo: 'The OECD warns that it can fund the move from full time to part time.' },
    ],
  },
  linea: {
    titulo: 'Forty-seven years of the same ban',
    dek: 'The rule changed for almost everyone except disability retirement.',
    hitos: [
      { cuando: '1979', titulo: 'The ban begins', texto: 'Institutional Act 9 forbids adding disability retirement and any pay.' },
      { cuando: '1996', titulo: 'The allowance opens', texto: 'Decree 125/996 permits another activity to people on the temporary allowance.' },
      { cuando: '2000', titulo: 'The pension opens', texto: 'Law 17.266 lets people with the disability pension work.' },
      { cuando: 'April 2023', titulo: 'The lower house votes no', texto: 'An article asked for a partial retirement compatible with work. It had 42 votes in 97.' },
      { cuando: 'May 2023', titulo: 'The reform keeps the rule', texto: 'Law 20.130 repeats the ban in article 196.' },
      { cuando: 'April 2026', titulo: 'The Social Dialogue recommends it', texto: 'The final report asks to study “alternatives that enable the compatibility of the activity”.' },
      { cuando: 'August 2026', titulo: 'The police get it', texto: 'Decree 220/026 permits another activity with the police allowance, except security work.' },
      { cuando: 'October 2026', titulo: 'The new bill leaves it out', texto: 'The government sends retirement changes. The ban in article 196 A stays the same.' },
    ],
  },
  hoy: {
    titulo: 'If this is your case, before you accept a job',
    dek: 'This is general information. It is not legal advice.',
    pasos: [
      { t: 'Check the exact name of your benefit', d: 'The rules change with the name.' },
      { t: 'Ask the BPS in writing', d: 'MIDES says you must give up the retirement. Ask whether you can recover it later.' },
      { t: 'Do not start before the answer', d: 'The BPS runs incompatibility checks on this retirement.' },
      { t: 'If you have not retired yet, ask about the allowance', d: 'It is the benefit that permits another activity. It lasts 3 years at most.' },
    ],
  },
  huecos: {
    titulo: 'What we do not know',
    dek: 'We looked for this data and did not find it published.',
    items: [
      'What the BPS does with the retirement of a person who returns to work: suspension, removal or repayment.',
      'Whether a person can recover disability retirement after giving it up.',
      'How many people exhaust the allowance and have no retirement and no job.',
      'The medical causes of new awards and how many claims are rejected.',
      'Whether the BPS applies article 18 of Decree 125/996 in the same way since the 2023 reform.',
      'Whether there is another bill in Parliament. We did not use its tracking system.',
    ],
  },
  leak: [
    'Disability retirement is incompatible with any activity (BPS and Law 20.130, art. 196 A)',
    'The disability pension has allowed work since 2000 and deducts 33% above $ 55,725',
    'Wanted: how many people exhaust the 3-year allowance and are left with no cover',
  ],
  fuentesTitulo: 'Sources',
  fuentes: ['Uruguayan law', 'Uruguayan figures', 'Rules of other countries', 'Effect studies'],
}

const IMPO = 'https://www.impo.com.uy/bases'
const src = (outlet: string, title: string, url: string, date?: string): PressSource => ({ outlet, title, url, date })

const FUENTES: [PressSource[], PressSource[], PressSource[], PressSource[]] = [
  [
    src('IMPO', 'Ley 20.130, arts. 33, 49, 162, 163 y 196', `${IMPO}/leyes/20130-2023`),
    src('IMPO', 'Acto Institucional 9, art. 74', `${IMPO}/actos-institucionales/9-1979/74`),
    src('IMPO', 'Decreto 125/996, art. 18', `${IMPO}/decretos/125-1996`),
    src('IMPO', 'Ley 17.266, pensión por invalidez y trabajo', `${IMPO}/leyes/17266-2000`),
    src('IMPO', 'Ley 17.847, art. 1', `${IMPO}/leyes/17847-2004`),
    src('IMPO', 'Ley 15.800, art. 28', `${IMPO}/leyes/15800-1986`),
    src('IMPO', 'Ley 16.074, arts. 25 y 69', `${IMPO}/leyes/16074-1989`),
    src('IMPO', 'Ley 20.506, subsidio al empleo', `${IMPO}/leyes/20506-2026`),
    src('IMPO', 'Decreto 230/023, art. 17.11', `${IMPO}/decretos/230-2023`),
    src('IMPO', 'Decreto 220/026, subsidio policial', `${IMPO}/decretos/220-2026`),
    src('IMPO', 'Ley 18.651, cuota en el Estado', `${IMPO}/leyes/18651-2010`),
    src('IMPO', 'Ley 19.691, cuota en empresas', `${IMPO}/leyes/19691-2018`),
    src('MIDES', 'Preguntas frecuentes, trabajo y jubilación', 'https://www.gub.uy/ministerio-desarrollo-social/comunicacion/comunicados/preguntas-frecuentes', '2025-11-06'),
    src('BPS', 'Jubilación por incapacidad total', 'https://www.bps.gub.uy/3501/jubilacion-por-incapacidad-total.html'),
    src('BPS', 'Subsidio transitorio por incapacidad parcial', 'https://www.bps.gub.uy/9780/subsidio-transitorio-por-incapacidad-parcial.html'),
    src('Cámara de Representantes', 'Diario de Sesiones 4455, pág. 140', 'http://www.diputados.gub.uy/wp-content/uploads/2023/05/d4455.pdf', '2023-04-25'),
    src('Diálogo Social', 'Informe final, pág. 55. Copia en el sitio del Frente Amplio', 'https://www.frenteamplio.uy/wp-content/uploads/dialogo_social_informe_final.pdf', '2026-04'),
    src('Cámara de Representantes', 'Repartido 784', 'https://documentos.diputados.gub.uy/docs/L50/Repartid/R0784.pdf', '2026-11'),
  ],
  [
    src('BPS', 'Boletín Estadístico 2026', 'https://www.bps.gub.uy/bps/file/21836/5/boletin-estadistico-2026.pdf'),
    src('BPS', 'Montos y aumentos de pasividades', 'https://www.bps.gub.uy/6182/montos-y-aumentos-de-pasividades.html'),
    src('BPS', 'Comentarios 131, altas de 2024', 'https://www.bps.gub.uy/23897/131-analisis-de-las-altas-jubilatorias-del-banco-de-prevision-social-ano-2024.html'),
    src('BPS', 'Comentarios 130, gasto y programas de 2024', 'https://www.bps.gub.uy/23779/130--prestaciones-del-bps-para-personas-con-discapacidad-para-el-ano-2024-actualizacion.html'),
    src('ONSC', 'Trayectorias laborales, serie 2010–2024', 'https://www.gub.uy/oficina-nacional-servicio-civil/sites/oficina-nacional-servicio-civil/files/documentos/publicaciones/Informe%20Trayectorias%20PCD_final.pdf'),
    src('ONSC', 'Ingreso de personas con discapacidad al Estado, 2025', 'https://www.gub.uy/oficina-nacional-servicio-civil/comunicacion/publicaciones/ingreso-personas-discapacidad-estado-2025'),
    src('Reddit', 'La consulta en r/uruguay', 'https://www.reddit.com/r/uruguay/comments/1yq4ejm/', '2026-12-21'),
  ],
  [
    src('Superintendencia de Pensiones, Chile', 'Pensión de invalidez y empleo', 'https://www.spensiones.cl/portal/institucional/594/w3-propertyvalue-9923.html'),
    src('Corte Constitucional, Colombia', 'Sentencia C-072 de 2003', 'https://www.corteconstitucional.gov.co/relatoria/2003/C-072-03.htm'),
    src('borger.dk, Dinamarca', 'Førtidspension', 'https://www.borger.dk/pension-og-efterloen/Foertidspension-oversigt/Foertidspension-nye-regler'),
    src('Alemania', 'SGB VI, § 96a', 'https://www.gesetze-im-internet.de/sgb_6/__96a.html'),
    src('NAV, Noruega', 'Uføretrygd', 'https://www.nav.no/uforetrygd'),
    src('NAV, Noruega', 'Cambios de 2026', 'https://www.nav.no/regelendring-uforetrygd'),
    src('Försäkringskassan, Suecia', 'Trabajo y prestación anterior a julio de 2008', 'https://www.forsakringskassan.se/privatperson/vuxen-med-funktionsnedsattning/sa-paverkas-din-sjukersattning-av-arbete-eller-studier-for-dig-som-fatt-beslut-fore-1-juli-2008'),
    src('Försäkringskassan, Suecia', 'Prestación en reposo, 24 meses', 'https://www.forsakringskassan.se/privatperson/vuxen-med-funktionsnedsattning/sa-paverkas-din-sjukersattning-av-arbete-eller-studier-for-dig-som-fatt-beslut-1-juli-2008-eller-efter'),
    src('gov.uk', 'Universal Credit y salario', 'https://www.gov.uk/universal-credit/how-your-wages-affect-your-payments'),
    src('gov.uk', 'ESA, trabajo permitido', 'https://www.gov.uk/government/publications/employment-and-support-allowance-permitted-work-form/permitted-work-factsheet'),
    src('gov.uk', 'Encuesta a beneficiarios, 2024', 'https://www.gov.uk/government/publications/work-aspirations-and-support-needs-of-health-and-disability-customers-final-findings-report/work-aspirations-and-support-needs-of-health-and-disability-customers-final-findings-report--2'),
    src('ETK, Finlandia', 'Pensión por incapacidad', 'https://www.etk.fi/en/finnish-pension-system/pensions/earnings-related-pension-benefits/disability-pension/'),
    src('ETK, Finlandia', 'Proyecto para 2028', 'https://www.etk.fi/en/topical-issues/a-new-model-would-allow-greater-flexibility-in-combining-employment-and-pensions/', '2026-04-20'),
    src('Federal Register, EE. UU.', 'Montos de 2026', 'https://www.federalregister.gov/documents/2025/11/03/2025-19763/cost-of-living-increase-and-other-determinations-for-2026'),
    src('EE. UU.', '20 CFR 404.1592b, reingreso en 60 meses', 'https://www.law.cornell.edu/cfr/text/20/404.1592b'),
    src('Canadá', 'CPP, reingreso', 'https://www.canada.ca/en/services/benefits/publicpensions/cpp-disability-benefit/reinstatement.html'),
    src('UWV, Países Bajos', 'Volver a la WIA', 'https://www.uwv.nl/nl/wia/opnieuw-wia'),
    src('AHV-IV, Suiza', 'Folleto 4.04', 'https://www.ahv-iv.ch/p/4.04.d'),
    src('Biblioteca AFIP, Argentina', 'Ley 27.829, art. 9', 'https://biblioteca.afip.gob.ar/dcp/LEY_C_027829_2026_11_19'),
    src('Infoleg, Argentina', 'Ley 24.241, art. 34', 'https://servicios.infoleg.gob.ar/infolegInternet/anexos/0-4999/639/texact.htm'),
    src('Planalto, Brasil', 'Ley 8.213, art. 46', 'https://www.planalto.gov.br/ccivil_03/leis/l8213cons.htm'),
    src('BOE, España', 'Ley General de la Seguridad Social, art. 198', 'https://www.boe.es/buscar/act.php?id=BOE-A-2015-11724'),
    src('OCDE', 'Disability, Work and Inclusion, cap. 1', 'https://oecd.org/en/publications/disability-work-and-inclusion_1eaa5e9c-en/full-report/component-6.html', '2022'),
  ],
  [
    src('Kostøl y Mogstad', 'Noruega, descuento gradual', 'https://docs.iza.org/dp6702.pdf', '2012'),
    src('Ruh y Staubli', 'Austria, límite de ingreso', 'https://docs.iza.org/dp11667.pdf', '2018'),
    src('Zaresani y Olivo-Villabrille', 'Alberta, ingreso libre', 'https://docs.iza.org/dp14565.pdf', '2021'),
    src('Andersson, IFAU', 'Suecia, descuento gradual', 'https://www.ifau.se/globalassets/pdf/se/2018/r-2018-06-ekonomiska-incitament-till-arbete-inom-sjukforsakringssystemet.pdf', '2018'),
    src('Andersson, IFAU', 'Suecia, documento de trabajo con las tablas', 'https://www.econstor.eu/bitstream/10419/201445/1/1019838744.pdf', '2018'),
    src('Försäkringskassan', 'Suecia, uso y trabajo con prestación parcial', 'https://www.forsakringskassan.se/download/18.45f2d925199b1648d8052/1760515623126/sjukersattning-2003-2023-socialforsakringsrapport-2025-9.pdf', '2025'),
    src('Journal of Health Economics', 'Bélgica, empleo con apoyo', 'https://doi.org/10.1016/j.jhealeco.2024.102958', '2025'),
    src('Abt Associates', 'Estados Unidos, BOND', 'https://www.abtglobal.com/sites/default/files/files/Projects/PDFs/2019/BOND%20Brief_v5.pdf', '2019'),
    src('Bütler y otros', 'Suiza, premio en efectivo', 'https://repec.iza.org/dp8715.pdf', '2015'),
    src('Banco Mundial', 'Hungría, reevaluación masiva', 'https://doi.org/10.1596/1813-9450-10575', '2023'),
    src('Campolieti y Riddell', 'Canadá, reingreso automático', 'https://econpapers.repec.org/RePEc:eee:pubeco:v:96:y:2012:i:3:p:306-316', '2012'),
    src('Economica', 'Finlandia, reingreso automático', 'https://doi.org/10.1111/ecca.70005', '2025'),
  ],
]

/** Une la cifra con su signo. Sin esto, el teléfono corta la línea entre «2,3» y «%». */
function unirCifras(texto: InText): InText {
  return JSON.parse(JSON.stringify(texto)
    .replace(/(\d) %/g, '$1\u00a0%')
    .replace(/([$€£]) (?=\d)/g, '$1\u00a0')) as InText
}

const TEXTO = { es: unirCifras(ES), en: unirCifras(EN) }

export function inContent(locale: string): InText {
  return locale === 'en' ? TEXTO.en : TEXTO.es
}

export function inSources(locale: string) {
  return FUENTES.map((items, i) => ({ title: inContent(locale).fuentes[i]!, items: items.map(pressSourceItem) }))
}

/** La tarjeta del índice. Vive acá para no tocar `investigaciones.ts`, que otras sesiones editan. */
export function inCard(locale: string) {
  return locale === 'en'
    ? { eyebrow: 'Own investigation · social security', title: EN.titulo, dek: EN.bajada, tags: ['Disability', 'Work', 'Simulator'] }
    : { eyebrow: 'Investigación propia · seguridad social', title: ES.titulo, dek: ES.bajada, tags: ['Discapacidad', 'Trabajo', 'Simulador'] }
}
