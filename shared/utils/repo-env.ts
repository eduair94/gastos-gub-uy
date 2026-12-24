import { existsSync, readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { parse } from "dotenv";

/**
 * Carga claves sueltas del `.env` de la raíz del repo cuando PM2 corre el dashboard desde `app/`.
 *
 * El dashboard arranca con `cwd: ./app`, así que `shared/config.ts` lee `app/.env`. Algunos secretos
 * viven sólo en el `.env` de la raíz (la IA, Resend). Esta función copia nada más las claves pedidas.
 * Una variable que ya está en el proceso gana: nunca se pisa.
 */
export function loadRepoEnvKeys(keys: readonly string[]): void {
  const cwd = process.cwd();
  const candidates = basename(cwd).toLowerCase() === "app"
    ? [resolve(cwd, "../.env"), resolve(cwd, ".env")]
    : [resolve(cwd, ".env")];

  for (const file of candidates) {
    if (!existsSync(file)) continue;
    try {
      const values = parse(readFileSync(file));
      for (const key of keys) {
        if (!process.env[key] && values[key]) process.env[key] = values[key];
      }
    } catch {
      // Un archivo ilegible no corta nada: la variable del proceso sigue disponible.
    }
  }
}
