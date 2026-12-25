/**
 * Las correcciones que publica una edición semanal.
 *
 * Una nota retirada del sitio no le avisa a quien la leyó por correo. La corrección va por el mismo
 * canal, en el correo y en la página de la edición. Las cifras se midieron el 25-12-2026.
 */
export interface NewsletterNotice {
  title: string;
  paragraphs: string[];
  linkLabel: string;
  path: string;
}

const NOTICES: Record<string, NewsletterNotice> = {
  "resumen-semanal-2026-12-21": {
    title: "Corrección: retiramos 104 notas diarias",
    paragraphs: [
      "Entre el 17 de agosto y el 24 de diciembre publicamos y enviamos por correo notas diarias con cifras equivocadas. Volvimos a medir todas y retiramos 104. Las empresas y las personas nombradas no causaron el error.",
      "Seis notas decían que alguien ganaba su primera adjudicación, y ya le vendía al Estado: Doriler, Forttete Moreira, Bertolino Bonet, Orígenes Representación, Castelo Scelza y Morales Becerra.",
      "Las otras le atribuían a una sola empresa lo que ganaron varias, comparaban precios de unidades distintas, sumaban dos meses como si fueran uno o repetían un total mal cargado en la ficha oficial.",
      "También corregimos el monto de 25 compras en las fichas de gasto reiterado. Una le atribuía a CONVI $ 708,9 millones. La resolución firmada dice $ 2,3 millones.",
    ],
    linkLabel: "Ver las 104 notas retiradas y el motivo de cada una",
    path: "/investigaciones/diario/correcciones",
  },
};

export function noticeFor(slug: string): NewsletterNotice | null {
  return NOTICES[slug] ?? null;
}
