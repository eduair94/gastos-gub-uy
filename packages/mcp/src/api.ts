/**
 * Lo único que una herramienta necesita para leer el sitio.
 *
 * El paquete stdio lo cumple por HTTP ([client.ts](client.ts)). El servidor del sitio lo cumple sin
 * salir del proceso (`app/server/api/mcp.ts`). Las herramientas son las mismas en los dos.
 */
export interface SiteApi {
  get: (path: string, params?: Record<string, unknown>) => Promise<unknown>
  post: (path: string, body?: unknown) => Promise<unknown>
}
