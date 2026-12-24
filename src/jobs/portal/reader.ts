/**
 * Lee fichas de comprasestatales.gub.uy al ritmo que acordamos con el sitio: un pedido por segundo.
 *
 * Corta si el portal deja de contestar. Sin ese corte, 2.500 fichas colgadas a 15 s cada una son más
 * de diez horas de trabajo, y pisan los barridos de la madrugada.
 */
import { createSiteReader, type SiteFile, type SiteReader } from "../lib/comprasestatales-reader";
import { itemPageUrls } from "../../../shared/utils/item-pages";

const SITE = "https://www.comprasestatales.gub.uy";
const REQUEST_GAP_MS = 1000;
const TIMEOUT_MS = 15_000;
export const MAX_UNANSWERED_IN_A_ROW = 5;

/** El portal dejó de contestar. */
export class PortalDownError extends Error {}

export interface PortalPage {
  /** La ficha y las páginas siguientes de ítems. `null` si el portal no la entregó entera. */
  pages: string[] | null;
  /** El portal contestó 404: la ficha no existe. */
  notFound: boolean;
}

export class PortalReader {
  private unanswered = 0;

  constructor(
    private readonly read: SiteReader = createSiteReader({ timeoutMs: TIMEOUT_MS }),
    private readonly gapMs = REQUEST_GAP_MS,
  ) {}

  /** Lanza `PortalDownError` tras varios pedidos seguidos sin respuesta. */
  async get(url: string): Promise<SiteFile> {
    await new Promise((resolve) => setTimeout(resolve, this.gapMs));
    const file = await this.read(url);
    this.unanswered = file.body || file.notFound ? 0 : this.unanswered + 1;
    if (this.unanswered >= MAX_UNANSWERED_IN_A_ROW) {
      throw new PortalDownError(`the portal did not answer ${this.unanswered} requests in a row`);
    }
    return file;
  }

  /** La ficha de una adjudicación, con todas sus páginas de ítems. */
  async award(compraId: string): Promise<PortalPage> {
    const first = await this.get(`${SITE}/consultas/detalle/id/${compraId}`);
    if (!first.body) return { pages: null, notFound: first.notFound };
    const pages = [first.body.toString("utf8")];
    for (const url of itemPageUrls(pages[0]!)) {
      const { body } = await this.get(url);
      if (!body) return { pages: null, notFound: false };
      pages.push(body.toString("utf8"));
    }
    return { pages, notFound: false };
  }

  async call(compraId: string): Promise<PortalPage> {
    const { body, notFound } = await this.get(`${SITE}/consultas/detalle/mostrar-llamado/1/id/${compraId}`);
    return { pages: body ? [body.toString("utf8")] : null, notFound };
  }
}
