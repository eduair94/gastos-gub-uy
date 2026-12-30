/**
 * Lo que un equipo de Uruguay lee de MEVIR y le manda al sitio. Puro.
 *
 * MEVIR no contesta fuera de Uruguay: el 29-12-2026 ninguno de los servidores de afuera llegó. El
 * lector (scripts/home-reader/mevir.mjs) manda la respuesta cruda. Este módulo la valida.
 */
import { isSupportedPliegoDocument } from "../services/pliego-extractor";

const ORIGIN = "https://apps.mevir.org.uy";
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** Un plano o un ZIP más grande no se lee. */
export const MAX_FILE_BYTES = 8_000_000;
const MAX_CALLS = 200;
const MAX_FILES_PER_CALL = 60;
/** Archivos que se piden por corrida. El lector corre cada hora. */
const MAX_WANTED = 15;

export interface MevirFile { uuid: string; name: string; mime: string; bytes: number }

export interface MevirCall {
  id: string;
  /** El título tal como lo escribe MEVIR. Puede traer un aviso en otra línea. */
  heading: string;
  state: "ABIERTO" | "CERRADO" | "ADJUDICADO";
  place: string;
  delivery: string;
  /** La hora de Uruguay sin zona: «2027-01-29T09:30:00». */
  published?: string | undefined;
  deadline: string;
  winner: string;
  files: MevirFile[];
}

export const isMevirUuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);
export const mevirCallUrl = (id: string): string => `${ORIGIN}/llamados/proveedores/llamado/${id}`;
export const mevirFileUrl = (uuid: string): string => `${ORIGIN}/mevir-upload-archivos/rest/llamado-laboral-proveedor/file/${uuid}`;

const text = (value: unknown, max = 1_000): string => typeof value === "string" ? value.trim().slice(0, max) : "";
const localTime = (value: unknown): string | undefined => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.exec(text(value))?.[0];
const list = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object") : [];

/** Los llamados legibles de la respuesta. Vacío si la respuesta no es la lista de MEVIR. */
export function readMevirFeed(payload: unknown): MevirCall[] {
  const form = (payload as { formLlamadoProveedor?: { llamados?: unknown } } | null)?.formLlamadoProveedor;
  const calls: MevirCall[] = [];
  for (const row of list(form?.llamados).slice(0, MAX_CALLS)) {
    const id = text(row.id);
    const heading = text(row.rubro);
    const deadline = localTime(row.fechaEntregaPropuesta);
    const state = text(row.estado);
    if (!/^\d{1,9}$/.test(id) || !heading || !deadline) continue;
    if (state !== "ABIERTO" && state !== "CERRADO" && state !== "ADJUDICADO") continue;
    const files = list(row.archivos).slice(0, MAX_FILES_PER_CALL).flatMap(({ uuid, nombre, mime, tamanio }) =>
      isMevirUuid(uuid) ? [{ uuid, name: text(nombre, 300), mime: text(mime, 120), bytes: Number(tamanio) || 0 }] : []);
    calls.push({
      id, heading, state, deadline, files,
      place: text(row.localidad, 200),
      delivery: text(row.direccionEntregaOferta, 300),
      published: localTime(row.fechaPublicacion),
      winner: text(row.adjudicatario),
    });
  }
  return calls;
}

const plain = (name: string): string => name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
export const isClarification = (file: MevirFile): boolean => /\baclaracion|\bcomunicado|\benmienda/.test(plain(file.name));
/** Un formulario para completar: no es el pliego. */
export const isAnnex = (file: MevirFile): boolean => /\banexo/.test(plain(file.name));
const isPliego = (file: MevirFile): boolean => /^cp\b/.test(plain(file.name)) && !isAnnex(file) && !isClarification(file);
/** Primero el pliego, después las aclaraciones, después lo demás, y al final los formularios. */
const rank = (file: MevirFile): number => isPliego(file) ? 0 : isClarification(file) ? 1 : isAnnex(file) ? 3 : 2;

export function orderedFiles(call: MevirCall): MevirFile[] {
  return [...call.files].sort((a, b) => rank(a) - rank(b));
}

export const isReadableFile = (file: MevirFile): boolean =>
  isSupportedPliegoDocument({ format: file.mime }) && file.bytes > 0 && file.bytes <= MAX_FILE_BYTES;

/** Los archivos de llamados abiertos que el sitio todavía no tiene. `clock` es la hora de Uruguay sin zona. */
export function wantedFiles(calls: MevirCall[], have: ReadonlySet<string>, clock: string): string[] {
  const uuids = calls
    .filter((call) => call.state === "ABIERTO" && call.deadline >= clock)
    .flatMap((call) => orderedFiles(call).filter(isReadableFile).map((file) => file.uuid));
  return [...new Set(uuids)].filter((uuid) => !have.has(uuid)).slice(0, MAX_WANTED);
}
