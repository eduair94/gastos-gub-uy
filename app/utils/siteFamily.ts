/**
 * «Uruguay a la vista»: los cuatro sitios del mismo autor, que la franja de arriba
 * (components/SiteFamilyStrip.vue) muestra como una familia.
 *
 * Los repos de Cambio Uruguay, Trama y Antojo tienen la misma lista, con los mismos nombres y orden:
 * un cambio acá va también allá.
 */
export const FAMILY_NAME = 'Uruguay a la vista'
/** La página que presenta a los cuatro. Vive sólo en Cambio Uruguay. */
export const FAMILY_PAGE = 'https://cambio-uruguay.com/proyectos'

export const FAMILY_SITES = [
  { id: 'cambio', name: 'Cambio Uruguay', href: 'https://cambio-uruguay.com/' },
  { id: 'conlatuya', name: 'Con la tuya', href: 'https://conlatuya.checkleaked.cc/' },
  { id: 'trama', name: 'Trama', href: 'https://tramasalud.uy/' },
  { id: 'antojo', name: 'Antojo', href: 'https://antojate.uy/' },
] as const
