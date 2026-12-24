/**
 * La página de baja de una campaña. Es HTML suelto y no una página de Nuxt: quien la abre no es
 * usuario del sitio. Con `confirmToken` muestra el botón que confirma.
 */
export function campaignPage(title: string, message: string, confirmToken?: string): string {
  // El token es un parámetro de la URL: `encodeURIComponent` lo deja sin comillas ni `<`.
  const form = confirmToken
    ? `<form method="post" action="/api/campaign/unsubscribe?token=${encodeURIComponent(confirmToken)}"><button type="submit">Darme de baja</button></form>`
    : ''
  return /* html */ `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${title} · gastos-gub</title>
    <style>
      body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; background: #0b0f14; color: #e5e7eb; }
      .card { max-width: 420px; margin: 24px; padding: 24px; text-align: center; }
      h1 { font-size: 18px; margin: 0 0 8px; }
      p { margin: 0; font-size: 14px; color: #9ca3af; }
      button { margin-top: 20px; min-height: 44px; padding: 0 20px; border: 0; border-radius: 6px; font: inherit; font-weight: 600; background: #e5e7eb; color: #0b0f14; cursor: pointer; }
    </style>
  </head>
  <body>
    <div class="card">
      <h1>${title}</h1>
      <p>${message}</p>
      ${form}
    </div>
  </body>
</html>`
}
