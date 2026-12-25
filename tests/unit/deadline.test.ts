/**
 * Plazos de los llamados. Sin DB ni red. Correr:
 *   npx tsx tests/unit/deadline.test.ts
 *
 * QUÉ PROTEGE. La fuente escribe la hora de Uruguay con sufijo `Z`. El sitio la comparaba con la
 * hora UTC: escondía cada llamado tres horas antes del cierre, y el correo decía "cierra mañana"
 * de un llamado que cerraba ese día.
 */
import { deadlineLimit, daysUntilDeadline, sourceClock } from "../../shared/utils/deadline";
import { deriveStatus } from "../../src/jobs/open-calls/project";
import { renderReminderEmail } from "../../src/emails/templates";

let failed = 0;
function ok(name: string, cond: boolean): void {
  console.log(`  ${cond ? "✓" : "✗"} ${name}`);
  if (!cond) failed++;
}

// El llamado cierra el 28 a las 10:00 de Montevideo.
const end = new Date("2026-12-28T10:00:00Z");
const at = (iso: string) => new Date(iso);
const status = (now: Date) => deriveStatus({ latestTenderKind: "llamado", tenderStatus: "active", endDate: end, hasAward: false }, now);

ok("el reloj de la fuente va tres horas atrás de UTC", sourceClock(at("2026-12-28T12:00:00Z")).toISOString() === "2026-12-28T09:00:00.000Z");
ok("a las 09:59 de Montevideo sigue abierto", status(at("2026-12-28T12:59:00Z")) === "open");
ok("a las 10:01 de Montevideo está cerrado", status(at("2026-12-28T13:01:00Z")) === "closed");
ok("dos horas antes del cierre es hoy, no mañana", daysUntilDeadline(end, at("2026-12-28T11:00:00Z")) === 0);
ok("a las 23:00 de la víspera es mañana", daysUntilDeadline(end, at("2026-12-28T02:00:00Z")) === 1);
ok("seis días antes son seis", daysUntilDeadline(end, at("2026-12-22T15:00:00Z")) === 6);
ok("vencido, vacío o ilegible no da un número", [
  daysUntilDeadline(end, at("2026-12-28T13:01:00Z")),
  daysUntilDeadline(null),
  daysUntilDeadline("no es fecha"),
].every(v => v === null));

// `endsBefore=2026-12-28` omitía los 76 llamados que cerraban ese día.
ok("«hasta el 28» incluye un cierre del 28 a las 10:00", deadlineLimit("2026-12-28")! >= end);
ok("«hasta el 27» no lo incluye", deadlineLimit("2026-12-27")! < end);
ok("con hora, el tope es esa hora", deadlineLimit("2026-12-28T09:00:00Z")!.toISOString() === "2026-12-28T09:00:00.000Z");
ok("lo que no es una fecha no filtra", [undefined, "", "mañana", ["2026-12-28"]].every(v => deadlineLimit(v) === null));

const mail = renderReminderEmail({
  call: { title: "Tóner", url: "https://x/llamados/1", endDate: end } as Parameters<typeof renderReminderEmail>[0]["call"],
  daysLeft: 0,
  appBaseUrl: "https://x",
  unsubscribeUrl: "https://x/baja",
});
ok("el asunto dice lo que falta", mail.subject === "Recordatorio: un llamado guardado cierra hoy");
ok("el correo da la hora oficial, sin importar la zona del servidor", /10:00/.test(mail.html) && /10:00/.test(mail.text));

if (failed) process.exit(1);
