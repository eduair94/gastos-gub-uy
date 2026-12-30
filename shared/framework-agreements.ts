/**
 * Los convenios marco y el aviso de su vencimiento. Puro.
 *
 * Compras Estatales publica en cada adjudicación la «Fecha Vigencia». Una prórroga la cambia.
 * La fecha es un día de Uruguay sin hora: se guarda como medianoche UTC de ese día.
 */
import { sourceClock } from "./utils/deadline";

/** Los días que faltan cuando sale cada aviso, de mayor a menor. */
export const EXPIRY_STAGES = [90, 30] as const;

const DAY_MS = 86_400_000;

/** Lo que la persona ya sabe del convenio que sigue. */
export interface AgreementSeen {
  validUntil: Date;
  /** El último aviso de vencimiento que ya no hace falta mandar. */
  stage?: number | undefined;
}

export type AgreementNotice =
  | { kind: "moved"; from: Date; to: Date; daysLeft: number }
  | { kind: "expiring"; to: Date; daysLeft: number };

/** Días de calendario hasta el último día de vigencia. 0 es hoy. Negativo si ya venció. */
export function daysOfValidity(validUntil: Date | string, now: Date = new Date()): number {
  return Math.floor(new Date(validUntil).getTime() / DAY_MS) - Math.floor(sourceClock(now).getTime() / DAY_MS);
}

function stageOf(daysLeft: number): number | undefined {
  return [...EXPIRY_STAGES].reverse().find((days) => daysLeft <= days);
}

/** Lo que se anota al seguir un convenio, y después de cada aviso. */
export function agreementSeen(validUntil: Date, now: Date): AgreementSeen {
  const stage = stageOf(daysOfValidity(validUntil, now));
  return stage === undefined ? { validUntil } : { validUntil, stage };
}

/** `null` si no hay nada que avisar. Una fecha nueva se avisa siempre, también después de vencer. */
export function agreementNotice(seen: AgreementSeen, validUntil: Date, now: Date): AgreementNotice | null {
  const daysLeft = daysOfValidity(validUntil, now);
  if (validUntil.getTime() !== seen.validUntil.getTime()) return { kind: "moved", from: seen.validUntil, to: validUntil, daysLeft };
  const stage = stageOf(daysLeft);
  if (daysLeft < 0 || stage === undefined || stage >= (seen.stage ?? Infinity)) return null;
  return { kind: "expiring", to: validUntil, daysLeft };
}
