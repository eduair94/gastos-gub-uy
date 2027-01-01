/**
 * El primer seguimiento: la Ley de Competitividad y Reducción del Costo de Vida.
 *
 * Lo escribió un asistente de IA a pedido del dueño y lo revisa un diff. Cada hecho se leyó en la fuente que cita, el 31 de
 * diciembre de 2026. Los titulares nuevos los suma src/jobs/press/update-trackings.ts.
 *
 * TRAMPA: el artículo cambió de número en cada versión. Fue el 141 en el proyecto, el 139 en la nota de
 * El Observador sobre Diputados y es el 118 en la ley. En la ley, el 139 trata del Banco Central.
 */
import type { Tracking, TrackingEvent, TrackingSource } from '../../types/tracking'

const LAW: TrackingSource = { name: 'Presidencia · texto promulgado (PDF)', url: 'https://medios.presidencia.gub.uy/legal/2026/leyes/12/cons_min_462.pdf' }

/** El mediodía de Montevideo: ninguna de estas fuentes dice la hora. */
const day = (iso: string) => new Date(`${iso}T15:00:00Z`)

type Written = Pick<TrackingEvent, 'text' | 'sources'> & { key: string, date: string, textEn: string, kind?: 'norma' }

const written = ({ date, kind, ...event }: Written): TrackingEvent =>
  ({ ...event, date: day(date), kind: kind ?? 'nota-editorial', outletId: null, sourceType: null })

const events: TrackingEvent[] = [
  written({
    key: 'ley-competitividad:promulgacion',
    date: '2026-12-24',
    kind: 'norma',
    text: 'El Poder Ejecutivo promulgó la Ley 20.584. El registro simplificado quedó en el artículo 118.',
    textEn: 'The Executive promulgated Law 20.584. The simplified registration is in article 118.',
    sources: [LAW],
  }),
  written({
    key: 'ley-competitividad:senado-final',
    date: '2026-12-15',
    text: 'El Senado aceptó los cambios de Diputados y sancionó la ley. El Observador y Caras y Caretas contaron 23 votos en 27. La diaria contó 24 en 28.',
    textEn: 'The Senate accepted the changes made by the House and passed the law. El Observador and Caras y Caretas counted 23 votes out of 27. La diaria counted 24 out of 28.',
    sources: [
      { name: 'El Observador', url: 'https://www.elobservador.com.uy/nacional/triunfo-el-viejo-y-querido-lobby-criticas-la-oposicion-los-diputados-y-halagos-oddone-el-senado-sanciono-la-ley-competitividad-n6067278' },
      { name: 'Caras y Caretas', url: 'https://www.carasycaretas.com.uy/politica/el-senado-sanciono-la-ley-competitividad-y-reduccion-del-costo-vida-n101982' },
      { name: 'la diaria', url: 'https://ladiaria.com.uy/politica/articulo/2026/12/el-senado-aprobo-definitivamente-el-proyecto-sobre-competitividad-y-reduccion-del-costo-de-vida/' },
    ],
  }),
  written({
    key: 'ley-competitividad:diputados-articulo',
    date: '2026-12-08',
    text: 'El Observador informó que el Frente Amplio, el Partido Nacional y el Partido Independiente votaron el artículo del segundo importador con cambios. El Partido Colorado propuso la redacción del Senado y no juntó los votos.',
    textEn: 'El Observador reported that Frente Amplio, Partido Nacional and Partido Independiente voted for the second-importer article with changes. Partido Colorado proposed the Senate wording and did not get the votes.',
    sources: [{ name: 'El Observador', url: 'https://www.elobservador.com.uy/nacional/competitividad-y-costo-vida-el-consenso-general-la-divisiones-la-coalicion-el-articulo-que-cabildo-lo-que-voto-salle-y-el-retrogusto-amargo-el-fa-n6066711' }],
  }),
  written({
    key: 'ley-competitividad:diputados-general',
    date: '2026-12-08',
    text: 'La Cámara de Representantes aprobó el proyecto en general, con cambios. La diaria contó 96 votos a favor y 2 en contra.',
    textEn: 'The House of Representatives passed the bill in general, with changes. La diaria counted 96 votes for and 2 against.',
    sources: [{ name: 'la diaria', url: 'https://ladiaria.com.uy/politica/articulo/2026/12/diputados-aprobo-por-amplia-mayoria-el-proyecto-de-ley-de-competitividad/' }],
  }),
  written({
    key: 'ley-competitividad:comision-diputados',
    date: '2026-12-04',
    text: 'La Comisión de Hacienda de Diputados cambió el artículo. El Observador informó que el plazo pasó de un año a un año y medio, y que el Poder Ejecutivo debe aplicarlo de forma gradual.',
    textEn: 'The House finance committee changed the article. El Observador reported that the waiting period went from one year to a year and a half, and that the Executive must apply it gradually.',
    sources: [{ name: 'El Observador', url: 'https://www.elobservador.com.uy/nacional/con-cambios-al-articulo-del-segundo-importador-comision-diputados-aprobo-amplio-respaldo-proyecto-competitividad-n6066231' }],
  }),
  written({
    key: 'ley-competitividad:senado-primera',
    date: '2026-08-26',
    text: 'El Senado aprobó el proyecto por primera vez. Ámbito contó 31 votos en 31.',
    textEn: 'The Senate passed the bill for the first time. Ámbito counted 31 votes out of 31.',
    sources: [{ name: 'Ámbito', url: 'https://www.ambito.com/uruguay/el-senado-aprobo-unanimidad-la-ley-competitividad-pedidos-mayores-reformas-n6315334' }],
  }),
  written({
    key: 'ley-competitividad:presentacion',
    date: '2026-06-10',
    text: 'El gobierno presentó el proyecto. Presidencia informó que el ministro Gabriel Oddone llamó «buque insignia» a permitir varios importadores de un mismo producto.',
    textEn: 'The government presented the bill. The Presidency reported that minister Gabriel Oddone called allowing several importers of the same product its “flagship”.',
    sources: [{ name: 'Presidencia', url: 'https://www.gub.uy/presidencia/comunicacion/noticias/gobierno-presento-ley-competitividad-para-promover-empleo-actividad' }],
  }),
]

export const LEY_COMPETITIVIDAD: Tracking = {
  slug: 'ley-de-competitividad',
  origin: 'curado',
  status: 'publicado',
  title: { es: 'Ley de competitividad: el segundo importador', en: 'Competitiveness law: the second importer' },
  question: {
    es: '¿Quién puede importar un producto que ya tiene importador?',
    en: 'Who can import a product that already has an importer?',
  },
  summary: {
    es: 'La ley creó un registro más simple para quien quiera traer un producto que otra empresa ya registró. No alcanza a los productos registrados antes de la ley. Para los nuevos, hay que esperar un plazo y la reglamentación define cuáles entran.',
    en: 'The law created a simpler registration for anyone who wants to bring in a product that another company already registered. It does not cover products registered before the law. For new ones there is a waiting period, and the regulation defines which are included.',
  },
  quotes: [
    {
      cite: 'Artículo 118',
      text: 'El procedimiento de registro simplificado será aplicable una vez transcurrido el plazo de dieciocho meses desde la primera importación comercial del producto o veinticuatro meses desde la fecha del otorgamiento del primer registro del producto del país, lo que ocurra primero, para aquellos nuevos productos a registrar y que la reglamentación defina, excluyendo el conjunto de productos ya registrados con antelación a esta ley.', // ste100-ignore: cita textual
      note: {
        es: 'El artículo cambió de número en cada versión. Algunas notas lo citan como 139 o 140. En la ley promulgada es el 118.',
        en: 'The article number changed in each version. Some stories cite it as 139 or 140. In the promulgated law it is 118.',
      },
      source: LAW,
    },
    {
      cite: 'Artículo 119',
      text: 'Con el propósito de fomentar la concurrencia y la competencia en la adquisición de bienes, servicios y obras que realiza el Estado, las bases de contratación deberán contener reglas claras que maximicen la participación de oferentes en las distintas etapas del proceso de adquisición.', // ste100-ignore: cita textual
      note: {
        es: 'La misma ley cambia las reglas de las compras públicas, que son las que publica este sitio.',
        en: 'The same law changes the rules of public procurement, which is what this site publishes.',
      },
      source: LAW,
    },
  ],
  events,
  unknowns: [
    {
      es: 'Qué productos entran en el registro simplificado. La ley deja esa lista a la reglamentación.',
      en: 'Which products qualify for the simplified registration. The law leaves that list to the regulation.',
    },
    {
      es: 'En qué momento del trámite se excluyó a los productos ya registrados. No leímos el texto que votó el Senado en agosto.',
      en: 'At which point the already registered products were excluded. We have not read the text the Senate voted in August.',
    },
    {
      es: 'El recuento oficial de cada artículo en Diputados. No lo leímos. Por eso no decimos cómo votó cada diputado.',
      en: 'The official count for each article in the House. We have not read it, so we do not say how each member voted.',
    },
  ],
  corrections: [],
  matchTerms: [
    ...['competitividad', 'importador', 'subsiguiente'].map(term => ({ term, rare: true })),
    ...['ley', 'reduccion', 'vida', 'segundo', 'registro', 'simplificado', 'oddone', 'senado', 'diputados', 'reglamentacion'].map(term => ({ term, rare: false })),
  ],
  lawNumber: '20584',
  since: day('2026-06-10'),
  checkedAt: null,
  openedAt: day('2026-12-31'),
  lastEventAt: day('2026-12-24'),
  officialKey: LAW.url,
  rejectedReasons: [],
  model: null,
  answer: null,
}
