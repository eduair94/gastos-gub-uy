/**
 * El orden de los lugares que ofrece el buscador del mapa.
 *
 * Nominatim ordena por importancia mundial. Para «Salto» ponía primero dos ciudades de Brasil, y el
 * mapa es de proveedores del Estado uruguayo. Los lugares de Uruguay van primero y el resto sigue,
 * porque también hay proveedores de afuera.
 */
export interface NominatimResult {
  place_id?: number
  display_name?: string
  lat?: string
  lon?: string
  type?: string
  boundingbox?: string[]
  address?: { country_code?: string }
}

/** Los `limit` lugares a ofrecer: Uruguay primero y sin dos renglones iguales. */
export function rankPlaces(places: readonly NominatimResult[], limit = 5): NominatimResult[] {
  const seen = new Set<string>()
  const distinct = places.filter((place) => {
    const label = place.display_name ?? ''
    if (!label || seen.has(label)) return false
    seen.add(label)
    return true
  })
  const local = (place: NominatimResult) => place.address?.country_code === 'uy'
  return [...distinct.filter(local), ...distinct.filter(place => !local(place))].slice(0, limit)
}
