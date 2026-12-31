/**
 * La etiqueta de la tarjeta que se ve al compartir un enlace. Cada página la escribe en
 * español. La versión en inglés salía con «Proveedor» sobre un título en inglés.
 * `tests/unit/share-kicker.test.ts` falla si una página agrega una etiqueta sin traducir.
 */
const EN: Record<string, string> = {
  'Alertas': 'Alerts',
  'Análisis': 'Analysis',
  'Comparativa': 'Comparison',
  'Contactos': 'Contacts',
  'Contratos': 'Contracts',
  'Curro': 'Public money case',
  'Curros': 'Public money cases',
  'Cómo reportar': 'How to report',
  'Directorio': 'Directory',
  'Errores de carga': 'Data-entry errors',
  'Estadísticas': 'Statistics',
  'Intendencias': 'Departments',
  'Investigaciones': 'Investigations',
  'Investigación': 'Investigation',
  'Llamado abierto': 'Open call',
  'Llamado cerrado': 'Closed call',
  'Llamados': 'Calls',
  'Mapa': 'Map',
  'Organismo': 'Agency',
  'Organismos': 'Agencies',
  'Parlamento': 'Parliament',
  'Partidos': 'Parties',
  'Productos': 'Products',
  'Proveedor': 'Supplier',
  'Proveedores': 'Suppliers',
  'Quién está detrás': 'Who is behind this',
  'RSS': 'RSS',
  'Recopilatorio': 'Collection',
  'Recopilatorios': 'Collections',
  'Sobreprecios': 'Overpricing',
  'Ley 18.381': 'Law 18.381',
}

export function shareKicker(kicker: string, locale: string): string {
  return locale === 'en' ? EN[kicker] ?? kicker : kicker
}
