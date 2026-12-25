import { spawnSync } from "node:child_process";

/**
 * Pone en cero el tamaño máximo del volcado de memoria de este proceso.
 *
 * El servicio de PM2 corre con `LimitCORE=infinity` y sus procesos heredan ese permiso. Cuando V8
 * se queda sin heap, aborta y Linux escribe un archivo `core` con toda la memoria. El 24-12-2026 uno
 * de 2,9 GB dejó el disco del server 167 sin lugar y frenó los deploys de otra app durante un día.
 *
 * Node no expone `setrlimit`, por eso llama a `prlimit`. Los procesos hijos que arrancan después
 * heredan el límite. Un proceso que ya corría no cambia.
 *
 * Devuelve si el límite quedó puesto. Nunca lanza: un volcado de más no justifica no arrancar.
 */
export function disableCoreDumps(): boolean {
  if (process.platform !== "linux") return false;

  const result = spawnSync("prlimit", ["--core=0:0", "--pid", String(process.pid)], {
    encoding: "utf8",
    timeout: 5_000,
  });
  if (result.status === 0) return true;

  const reason = result.error?.message ?? (result.stderr.trim() || `exit ${result.status}`);
  console.warn(`[core-dumps] el límite sigue como estaba: ${reason}`);
  return false;
}
