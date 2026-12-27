/**
 * Mide el espacio vacío de una página ya cargada, o de un panel abierto (`panel`, un selector).
 *
 * `measureEmptySpace` corre DENTRO del navegador. El script la manda como texto,
 * así que no puede usar nada de afuera de su propio cuerpo.
 *
 * Devuelve cinco clases de defecto, siempre en píxeles CSS:
 *  - `franja`: una banda del contenido sin nada pintado de lado a lado.
 *  - `columna`: una columna que termina mucho antes que la de al lado.
 *  - `mapa`: un mapa o un dibujo más alto que la pantalla.
 *  - `aplastado`: una zona que se desplaza a la que lo fijo de al lado le comió el lugar.
 *  - `vacio`: un ítem de lista que ocupa lugar y no muestra nada.
 */
export function measureEmptySpace(limits, panel = '') {
  const root = panel ? [...document.querySelectorAll(panel)].at(-1) : document.querySelector('main') ?? document.body
  const seen = new Map()
  const style = (el) => {
    if (!seen.has(el)) seen.set(el, getComputedStyle(el))
    return seen.get(el)
  }
  // Un elemento fijo o pegajoso acompaña al scroll: no deja un hueco a la vista.
  const floats = (el) => {
    for (let e = el; e && e !== root; e = e.parentElement) {
      const p = style(e).position
      if (p === 'fixed' || p === 'sticky') return true
    }
    return false
  }
  const box = r => ({ top: r.top + scrollY, bottom: r.bottom + scrollY, left: r.left, right: r.right })
  // Lo que un ancestro recorta no se ve. Así queda afuera el texto que es sólo para
  // lectores de pantalla y lo que se desplaza adentro de una caja.
  const clips = new Map([[document.documentElement, null]])
  const clipOf = (el) => {
    if (!el || el === document.documentElement) return null
    if (!clips.has(el)) {
      const outer = clipOf(el.parentElement)
      const own = style(el).overflow === 'visible' ? null : el.getBoundingClientRect()
      clips.set(el, own && outer ? meet(own, outer) : own ?? outer)
    }
    return clips.get(el)
  }
  const meet = (a, b) => ({
    top: Math.max(a.top, b.top),
    bottom: Math.min(a.bottom, b.bottom),
    left: Math.max(a.left, b.left),
    right: Math.min(a.right, b.right),
  })
  const add = (el, rect, clip) => {
    const r = clip ? meet(rect, clip) : rect
    if (r.right - r.left > 1 && r.bottom - r.top > 1) ink.push({ el, ...box(r) })
  }
  const MEDIA = 'img,svg,canvas,video,iframe,input,textarea,select,button,hr,.leaflet-container'

  // 1. Todo lo que pinta algo, con el elemento que lo pinta.
  const ink = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
  const range = document.createRange()
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === Node.TEXT_NODE) {
      if (!node.data.trim()) continue
      // `display: contents` no tiene caja y `checkVisibility` lo da por invisible. Su texto sí se ve.
      let el = node.parentElement
      while (style(el).display === 'contents') el = el.parentElement
      if (!el.checkVisibility({ visibilityProperty: true })) continue
      range.selectNodeContents(node)
      add(el, range.getBoundingClientRect(), clipOf(el))
      continue
    }
    const media = node.matches(MEDIA)
    const filled = !node.firstChild && style(node).backgroundColor !== 'rgba(0, 0, 0, 0)'
    // En un panel se ve el borde de cada tarjeta: el hueco se corta ahí, no en su primer texto.
    if (panel && node.firstChild && node.checkVisibility({ visibilityProperty: true })) {
      const s = style(node)
      const r = node.getBoundingClientRect()
      const edge = (y) => { add(node, { top: y, bottom: y + 2, left: r.left, right: r.right }, clipOf(node.parentElement)) }
      const fill = s.backgroundColor !== 'rgba(0, 0, 0, 0)'
      if (fill || parseFloat(s.borderTopWidth) > 0) edge(r.top)
      if (fill || parseFloat(s.borderBottomWidth) > 0) edge(r.bottom - 2)
    }
    if (!media && !filled) continue
    if (!node.checkVisibility({ visibilityProperty: true })) continue
    add(node, node.getBoundingClientRect(), clipOf(node.parentElement))
  }

  const name = (el) => {
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''
    return el.tagName.toLowerCase() + (cls ? `.${cls}` : '')
  }
  const found = []
  const report = (kind, size, limit, el, at) => {
    if (size > limit) found.push({ kind, size: Math.round(size), limit: Math.round(limit), where: name(el), at: Math.round(at) })
  }

  // 2. Franjas: huecos en la unión vertical de todo lo pintado. El último hueco
  // cuenta sólo si la página pasa de una pantalla: en una corta, el pie va abajo.
  const main = box(root.getBoundingClientRect())
  const pad = parseFloat(style(root).paddingTop) || 0
  const band = panel ? limits.panelBand : limits.band
  // Un panel de alto fijo con poco adentro deja aire al final de la zona que crece. No es un hueco.
  for (const el of panel ? root.querySelectorAll('*') : []) {
    if (!/auto|scroll/.test(style(el).overflowY) || Number(style(el).flexGrow) === 0 || el.scrollHeight > el.clientHeight + 1) continue
    const zone = box(el.getBoundingClientRect())
    const last = Math.max(zone.top, ...ink.filter(i => el.contains(i.el)).map(i => i.bottom))
    ink.push({ el, ...zone, top: last })
  }
  let y = main.top + pad
  for (const i of [...ink].sort((a, b) => a.top - b.top)) {
    if (i.top > y) report('franja', i.top - y, band, i.el, y)
    y = Math.max(y, i.bottom)
  }
  if (!panel && main.bottom > innerHeight * 1.2) report('franja', main.bottom - y, limits.band, root, y)

  // 3. Columnas: por cada elemento, hasta dónde llega lo que pinta adentro.
  const extent = new Map()
  for (const i of ink) {
    for (let e = i.el; e && e !== root.parentElement; e = e.parentElement) {
      const x = extent.get(e)
      if (x) x.bottom = Math.max(x.bottom, i.bottom)
      else extent.set(e, { bottom: i.bottom })
    }
  }
  const parents = new Set([...extent.keys()].map(e => e.parentElement).filter(Boolean))
  for (const parent of parents) {
    if (parent.closest('svg,table') || !root.contains(parent)) continue
    const kids = [...parent.children]
      .filter(k => !['absolute', 'fixed'].includes(style(k).position))
      .map(k => ({ el: k, ...box(k.getBoundingClientRect()) }))
      .filter(k => k.right > k.left && k.bottom > k.top)
    if (kids.length < 2 || kids.length > 400) continue
    for (const kid of kids) {
      if (kid.right - kid.left < limits.minColumn) continue
      const end = extent.get(kid.el)?.bottom ?? kid.top
      let row = end
      let next = Infinity
      for (const other of kids) {
        if (other === kid) continue
        const beside = other.left >= kid.right - 1 || other.right <= kid.left + 1
        if (beside && other.top < kid.bottom && other.bottom > kid.top) row = Math.max(row, extent.get(other.el)?.bottom ?? 0)
        if (!beside && other.top >= kid.bottom - 1) next = Math.min(next, other.top)
      }
      const gap = Math.min(row, next) - end
      if (gap <= limits.column) continue
      // Pegajosa cuenta sólo la que lleva la columna entera. Un encabezado de tabla o un
      // paginador pegajoso adentro no llena el hueco.
      const follows = e => style(e).position === 'sticky' && extent.get(e)?.bottom === end
        && e.getBoundingClientRect().height > (end - kid.top) / 2
      if (floats(kid.el) || [...kid.el.querySelectorAll('*')].some(follows)) continue
      report('columna', gap, limits.column, kid.el, end)
    }
  }

  // 4. Mapas y dibujos más altos que la parte útil de la pantalla. Un `canvas` queda
  // afuera: acá son barras, una fila por dato, y ese alto está lleno.
  for (const el of root.querySelectorAll('svg,.leaflet-container')) {
    if (el.parentElement.closest('svg,.leaflet-container') || !el.checkVisibility()) continue
    const r = el.getBoundingClientRect()
    report('mapa', r.height, innerHeight * limits.map, el, r.top + scrollY)
  }

  // 5. Zonas aplastadas: en una columna, lo fijo creció y a lo que se desplaza le quedó una
  // rendija que corta el contenido en cualquier lado.
  for (const el of [root, ...root.querySelectorAll('*')]) {
    const s = style(el)
    if (!/auto|scroll/.test(s.overflowY) || Number(s.flexGrow) === 0 || el.scrollHeight <= el.clientHeight + 1) continue
    const outer = el.parentElement
    const column = style(outer)
    if (!column.display.includes('flex') || !column.flexDirection.startsWith('column') || !el.checkVisibility()) continue
    const lost = outer.clientHeight - el.offsetHeight
    report('aplastado', lost, outer.clientHeight * (1 - limits.scroller), el, el.getBoundingClientRect().top + scrollY)
  }

  // 6. Ítems de lista en blanco: el dato llegó con otro nombre y no se pinta.
  for (const el of root.querySelectorAll('li')) {
    if (extent.has(el) || !el.checkVisibility({ visibilityProperty: true })) continue
    const clip = clipOf(el.parentElement)
    const r = clip ? meet(el.getBoundingClientRect(), clip) : el.getBoundingClientRect()
    if (r.bottom - r.top > 8 && r.right - r.left > 1) {
      found.push({ kind: 'vacio', size: Math.round(r.bottom - r.top), limit: 0, where: name(el.parentElement), at: Math.round(r.top + scrollY) })
    }
  }
  return { height: Math.round(main.bottom), ink: ink.length, found }
}
