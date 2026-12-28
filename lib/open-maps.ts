import { appSlug, deliveryPricePerKm, pharmacyAddress, supportEmail } from "@/data/env"

const nominatimBaseUrl = "https://nominatim.openstreetmap.org"
const osrmBaseUrl = "https://router.project-osrm.org"
const cacheDurationMs = 24 * 60 * 60 * 1000

export class MapProviderError extends Error {
  constructor(message: string, public readonly status = 502) {
    super(message)
    this.name = "MapProviderError"
  }
}

export type ResolvedMapAddress = {
  placeId: string | null
  formattedAddress: string
  latitude: number
  longitude: number
  city: string | null
  state: string | null
  zip: string | null
  country: string | null
}

type NominatimResult = {
  display_name?: string
  lat?: string
  lon?: string
  osm_type?: "node" | "way" | "relation"
  osm_id?: number
  address?: Record<string, string>
}

const cache = new Map<string, { expiresAt: number; value: unknown }>()
let nextNominatimRequestAt = 0
let nextOsrmRequestAt = 0

const getCached = <T>(key: string): T | null => {
  const cached = cache.get(key)
  if (!cached) return null
  if (cached.expiresAt <= Date.now()) {
    cache.delete(key)
    return null
  }
  return cached.value as T
}

const cacheValue = <T>(key: string, value: T): T => {
  cache.set(key, { value, expiresAt: Date.now() + cacheDurationMs })
  return value
}

const wait = async (kind: "nominatim" | "osrm") => {
  const now = Date.now()
  const next = kind === "nominatim" ? nextNominatimRequestAt : nextOsrmRequestAt
  const waitMs = Math.max(0, next - now)
  if (kind === "nominatim") nextNominatimRequestAt = Math.max(now, nextNominatimRequestAt) + 1000
  else nextOsrmRequestAt = Math.max(now, nextOsrmRequestAt) + 1000
  if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs))
}

async function fetchNominatim<T>(url: URL, cacheKey: string): Promise<T> {
  const cached = getCached<T>(cacheKey)
  if (cached !== null) return cached
  await wait("nominatim")
  const response = await fetch(url, {
    headers: { "User-Agent": `${appSlug}/1.0 (delivery address lookup; ${supportEmail})`, "Accept-Language": "en" },
    signal: AbortSignal.timeout(10000),
  })
  const data = await response.json()
  if (!response.ok) {
    throw new MapProviderError(
      response.status === 429
        ? "Address lookup is temporarily busy. Please wait a moment and try again."
        : "OpenStreetMap could not look up this address.",
      response.status === 429 ? 429 : 502
    )
  }
  return cacheValue(cacheKey, data as T)
}

function toResolvedAddress(result: NominatimResult): ResolvedMapAddress {
  const latitude = Number(result.lat)
  const longitude = Number(result.lon)
  if (!result.display_name || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    throw new MapProviderError("OpenStreetMap returned an incomplete address.", 400)
  }
  const address = result.address || {}
  return {
    placeId: result.osm_type && result.osm_id ? `${result.osm_type}:${result.osm_id}` : null,
    formattedAddress: result.display_name,
    latitude,
    longitude,
    city: address.city || address.town || address.village || address.municipality || address.county || null,
    state: address.state || address.region || null,
    zip: address.postcode || null,
    country: address.country || null,
  }
}

export async function searchOpenMapPlaces(input: string) {
  const query = input.trim()
  if (query.length < 3) return []
  const url = new URL(`${nominatimBaseUrl}/search`)
  url.search = new URLSearchParams({ q: query, format: "jsonv2", addressdetails: "1", limit: "5", countrycodes: "ng" }).toString()
  const results = await fetchNominatim<NominatimResult[]>(url, `search:${query.toLowerCase()}`)
  return results
    .filter((result) => result.osm_type && result.osm_id && result.display_name)
    .map((result) => ({ placeId: `${result.osm_type}:${result.osm_id}`, description: result.display_name as string }))
}

export async function resolveOpenMapPlace(placeId: string): Promise<ResolvedMapAddress> {
  const match = /^(node|way|relation):(\d+)$/.exec(placeId)
  if (!match) throw new MapProviderError("Select an address from the OpenStreetMap search results.", 400)
  const osmPrefix = { node: "N", way: "W", relation: "R" }[match[1] as "node" | "way" | "relation"]
  const url = new URL(`${nominatimBaseUrl}/lookup`)
  url.search = new URLSearchParams({ osm_ids: `${osmPrefix}${match[2]}`, format: "jsonv2", addressdetails: "1" }).toString()
  const results = await fetchNominatim<NominatimResult[]>(url, `place:${placeId}`)
  if (!results[0]) throw new MapProviderError("OpenStreetMap could not resolve the selected address.", 404)
  return toResolvedAddress(results[0])
}

export async function reverseGeocodeOpenMapLocation(latitude: number, longitude: number): Promise<ResolvedMapAddress> {
  const url = new URL(`${nominatimBaseUrl}/reverse`)
  url.search = new URLSearchParams({ lat: latitude.toFixed(5), lon: longitude.toFixed(5), format: "jsonv2", addressdetails: "1", zoom: "18" }).toString()
  return toResolvedAddress(await fetchNominatim<NominatimResult>(url, `reverse:${latitude.toFixed(5)}:${longitude.toFixed(5)}`))
}

async function geocodePharmacy() {
  const url = new URL(`${nominatimBaseUrl}/search`)
  url.search = new URLSearchParams({ q: pharmacyAddress, format: "jsonv2", limit: "1", countrycodes: "ng" }).toString()
  const results = await fetchNominatim<NominatimResult[]>(url, `pharmacy:${pharmacyAddress}`)
  const latitude = Number(results[0]?.lat)
  const longitude = Number(results[0]?.lon)
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) throw new MapProviderError("OpenStreetMap could not locate the pharmacy address.", 502)
  return { latitude, longitude }
}

export async function getOpenMapDeliveryQuote(latitude: number, longitude: number) {
  const origin = await geocodePharmacy()
  const cacheKey = `route:${origin.latitude.toFixed(5)}:${origin.longitude.toFixed(5)}:${latitude.toFixed(5)}:${longitude.toFixed(5)}`
  const cached = getCached<{ distanceMeters: number; distanceKm: number; deliveryFee: number }>(cacheKey)
  if (cached) return cached
  await wait("osrm")
  const url = `${osrmBaseUrl}/route/v1/driving/${origin.longitude},${origin.latitude};${longitude},${latitude}?overview=false&alternatives=false&steps=false`
  const response = await fetch(url, { headers: { "User-Agent": `${appSlug}/1.0 (${supportEmail})` }, signal: AbortSignal.timeout(15000) })
  const data = await response.json()
  if (!response.ok || data.code !== "Ok") throw new MapProviderError("OpenStreetMap could not calculate a road distance.", 502)
  const distanceMeters = Number(data.routes?.[0]?.distance)
  if (!Number.isFinite(distanceMeters) || distanceMeters < 0) throw new MapProviderError("OpenStreetMap returned an invalid road distance.", 502)
  const distanceKm = distanceMeters / 1000
  return cacheValue(cacheKey, { distanceMeters, distanceKm, deliveryFee: Math.ceil(distanceKm * deliveryPricePerKm) })
}
