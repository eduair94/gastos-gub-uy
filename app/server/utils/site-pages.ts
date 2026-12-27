import pages from './site-pages.json'

/** Una página escrita del sitio. La lista la arma `npm run build:site-pages`. */
export interface SitePage { path: string, title: string, description: string, headings: string[] }

export const SITE_PAGES: readonly SitePage[] = pages

const BY_PATH = new Map(SITE_PAGES.map(page => [page.path, page]))

/** La página pedida, o `undefined`. Acepta la dirección entera, con dominio, idioma, consulta o barra final. */
export function findSitePage(requested: string): SitePage | undefined {
  let path: string
  try {
    path = new URL(requested, 'http://site.local').pathname
  }
  catch {
    return undefined
  }
  return BY_PATH.get(path.replace(/\/+$/, '') || '/')
}
