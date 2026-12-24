/**
 * Los 19 actos que pagan timbre profesional, y a qué grupo de valores pertenece cada uno.
 *
 * Fuente: CJPPU, «Comparativo 2027» (Diario Oficial N° 32045, 20/11/2026). Los valores viven en
 * `timbre-values.ts`, que los indexa por grupo. Acá sólo está la relación acto → grupo, para que
 * un valor nuevo se cargue en un único lugar.
 *
 * El texto de cada acto está en i18n: `timbre.act.<id>`.
 */
export type TimbreSection = "documentos" | "salud" | "empresas";

export interface TimbreAct {
  id: string;
  section: TimbreSection;
  /** 1 a 9, el orden de columnas de `TIMBRE_VALUES_BY_SEMESTER`. */
  grupo: number;
  /** Inciso del artículo 71 de la Ley 17.738. */
  inciso: "A" | "C" | "G";
  /** El valor es el máximo de una tasa, no un monto fijo. */
  isMaximum?: true | undefined;
}

export const TIMBRE_SECTIONS: ReadonlyArray<TimbreSection> = ["documentos", "salud", "empresas"];

export const TIMBRE_ACTS: ReadonlyArray<TimbreAct> = [
  { id: "escrito", section: "documentos", grupo: 1, inciso: "A" },
  { id: "declaracionJurada", section: "documentos", grupo: 1, inciso: "G" },
  { id: "escritoJudicialExceptuado", section: "documentos", grupo: 3, inciso: "A" },
  { id: "documentoTecnico", section: "documentos", grupo: 5, inciso: "A" },
  { id: "guiaSemovientes", section: "documentos", grupo: 3, inciso: "A" },

  { id: "receta", section: "salud", grupo: 3, inciso: "A" },
  { id: "certificadoMedico", section: "salud", grupo: 2, inciso: "A" },
  { id: "certificadoCertificador", section: "salud", grupo: 3, inciso: "A" },
  { id: "certificadoPsicologico", section: "salud", grupo: 2, inciso: "A" },
  { id: "analisisLaboratorio", section: "salud", grupo: 2, inciso: "A" },
  { id: "examenDiagnostico", section: "salud", grupo: 2, inciso: "A" },
  { id: "cirugiaMenor", section: "salud", grupo: 4, inciso: "C" },
  { id: "cirugiaMayor", section: "salud", grupo: 7, inciso: "C" },
  { id: "parto", section: "salud", grupo: 5, inciso: "C" },
  { id: "libroRecetario", section: "salud", grupo: 6, inciso: "A" },

  { id: "balance", section: "empresas", grupo: 1, inciso: "G" },
  { id: "librosComercio", section: "empresas", grupo: 8, inciso: "G" },
  { id: "proyectoInversion", section: "empresas", grupo: 4, inciso: "A" },
  { id: "activoFiscal", section: "empresas", grupo: 9, inciso: "G", isMaximum: true },
];
