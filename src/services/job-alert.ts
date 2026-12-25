/**
 * Avisa a Sentry cuando una tarea programada falla.
 *
 * Sin esto, la falla quedaba sólo en el log de la caja. La importación del catálogo SICE dio 403 dos
 * lunes seguidos en diciembre de 2026 y nadie se enteró.
 */
import { randomUUID } from "node:crypto";

/** El mismo proyecto que usa el sitio (`sentryDsn` en app/nuxt.config.ts). Es público: sólo permite enviar. */
export const SENTRY_DSN = "https://13d732ed1672942eb797d5e1ae2ea4a6@o565953.ingest.us.sentry.io/4512654481096704";

/** Una tarea que corre cada dos minutos no manda un aviso cada dos minutos. */
const QUIET_MS = 12 * 60 * 60 * 1000;
const lastAlert = new Map<string, number>();

/** La última línea de error, sin contraseñas, correos ni claves. */
export function failureReason(stderr: string): string {
  const lines = stderr.split("\n").map(l => l.trim()).filter(l => l && !/^at |^\}|^\]/.test(l));
  const line = [...lines].reverse().find(l => /error|fail|❌/i.test(l)) ?? lines.at(-1) ?? "sin detalle";
  return line
    .replace(/\/\/[^/\s@]+@/g, "//***@")
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[correo]")
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, "[clave]")
    .slice(0, 300);
}

export function envelope(job: string, code: number, stderr: string, now = new Date()): string {
  const id = randomUUID().replace(/-/g, "");
  const event = {
    event_id: id,
    timestamp: now.toISOString(),
    platform: "node",
    level: "error",
    environment: "production",
    // Un problema por tarea: la misma falla mañana suma al mismo.
    fingerprint: ["cron", job],
    exception: { values: [{ type: "CronJobFailed", value: `${job} terminó con código ${code}: ${failureReason(stderr)}` }] },
    tags: { runtime: "cronserver", job },
  };
  return [{ event_id: id, dsn: SENTRY_DSN }, { type: "event" }, event].map(part => JSON.stringify(part)).join("\n");
}

/** Nunca lanza: un aviso que no sale no puede tirar al servidor de tareas. */
export async function alertJobFailure(job: string, code: number, stderr: string, send: typeof fetch = fetch, now = Date.now()): Promise<boolean> {
  if (now - (lastAlert.get(job) ?? -Infinity) < QUIET_MS) return false;
  lastAlert.set(job, now);
  const { host, pathname } = new URL(SENTRY_DSN);
  try {
    const res = await send(`https://${host}/api${pathname}/envelope/`, {
      method: "POST",
      headers: { "content-type": "application/x-sentry-envelope" },
      body: envelope(job, code, stderr),
      signal: AbortSignal.timeout(5000),
    });
    await res.arrayBuffer();
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return true;
  } catch (error) {
    console.warn(`[WARN] job alert not sent for ${job}: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
}
