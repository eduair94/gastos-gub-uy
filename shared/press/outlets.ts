/**
 * Los medios que lee el archivo de titulares.
 *
 * Sólo entra un feed que el medio publica y que su `robots.txt` permite a nuestro agente. LaRed21 no
 * está: niega `/feed` a todo agente. La política completa se publica en app/data/agenda.ts.
 *
 * `group` es el dueño. Dos medios del mismo grupo cuentan como uno cuando se mide cuánta prensa
 * independiente cubrió un tema. Búsqueda y Teledoce tienen los mismos accionistas, Cardoso y Pombo
 * (https://www.lr21.com.uy/comunidad/1496677-quien-es-quien-los-duenos-de-los-medios-mas-poderosos-de-uruguay-segun-ursec).
 * El dueño de Telenoche, Subrayado y Montevideo Portal no se confirmó. Los tres cuentan como uno.
 */
import type { NewsSourceType } from '../news-source-type'

export type FeedFormat = 'rss' | 'news-sitemap' | 'presidencia'

export interface Outlet {
  id: string
  name: string
  url: string
  format: FeedFormat
  type: NewsSourceType
  group: string
  /** El medio pide que la IA no use su contenido (`robots.txt`, leído el 31-12-2026). No sale por el MCP ni por el asistente. */
  noAi?: true | undefined
}

export const OUTLETS: readonly Outlet[] = [
  { id: 'el-pais', name: 'El País', url: 'https://www.elpais.com.uy/rss/informacion', format: 'rss', type: 'prensa', group: 'el-pais' },
  { id: 'el-observador', name: 'El Observador', url: 'https://www.elobservador.com.uy/sitemap-news.xml', format: 'news-sitemap', type: 'prensa', group: 'el-observador' },
  { id: 'la-diaria', name: 'la diaria', url: 'https://ladiaria.com.uy/feeds/articulos/', format: 'rss', type: 'prensa', group: 'la-diaria' },
  { id: 'montevideo-portal', name: 'Montevideo Portal', url: 'https://www.montevideo.com.uy/anxml.aspx?58', format: 'rss', type: 'prensa', group: 'sin-confirmar', noAi: true },
  { id: 'busqueda', name: 'Búsqueda', url: 'https://www.busqueda.com.uy/sitemap-news.xml', format: 'news-sitemap', type: 'prensa', group: 'cardoso-pombo' },
  { id: 'brecha', name: 'Brecha', url: 'https://brecha.com.uy/feed/', format: 'rss', type: 'prensa', group: 'brecha' },
  { id: 'caras-y-caretas', name: 'Caras y Caretas', url: 'https://www.carasycaretas.com.uy/sitemap-news.xml', format: 'news-sitemap', type: 'prensa', group: 'caras-y-caretas' },
  { id: 'subrayado', name: 'Subrayado', url: 'https://www.subrayado.com.uy/sitemap-news.xml', format: 'news-sitemap', type: 'prensa', group: 'sin-confirmar' },
  { id: 'telenoche', name: 'Telenoche', url: 'https://www.telenoche.com.uy/sitemap-news.xml', format: 'news-sitemap', type: 'prensa', group: 'sin-confirmar' },
  { id: 'telemundo', name: 'Telemundo', url: 'https://www.teledoce.com/feed/', format: 'rss', type: 'prensa', group: 'cardoso-pombo' },
  { id: 'el-telegrafo', name: 'El Telégrafo', url: 'https://www.eltelegrafo.com/feed/', format: 'rss', type: 'prensa', group: 'el-telegrafo' },
  { id: 'el-pueblo', name: 'El Pueblo', url: 'https://elpueblodigital.uy/feed/', format: 'rss', type: 'prensa', group: 'el-pueblo', noAi: true },
  { id: 'en-perspectiva', name: 'En Perspectiva', url: 'https://enperspectiva.uy/feed/', format: 'rss', type: 'prensa', group: 'en-perspectiva' },
  { id: 'presidencia', name: 'Presidencia', url: 'https://www.gub.uy/presidencia/comunicacion/noticias', format: 'presidencia', type: 'oficial', group: 'presidencia' },
]

export const NO_AI_OUTLETS: readonly string[] = OUTLETS.filter(o => o.noAi).map(o => o.id)

const BY_ID = new Map(OUTLETS.map(o => [o.id, o]))

export const outletById = (id: string): Outlet | undefined => BY_ID.get(id)
