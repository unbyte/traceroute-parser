import { addHop, asns, endpoint } from './common'
import { invalid } from './errors'
import { bracketLabel } from './mtr'
import {
  array,
  finite,
  isObject,
  type JsonObject,
  object,
  optionalString,
  string,
} from './structured'
import type { Endpoint, GeoLocation, Probe, Trace } from './types'

export function isNextJson(input: JsonObject) {
  if (!Array.isArray(input.Hops)) return false
  if (typeof input.TraceMapUrl === 'string') return true
  const first = input.Hops[0]?.[0]
  return isObject(first) && 'TTL' in first && 'Success' in first && 'Address' in first
}

export function coordinates(geo: GeoLocation, lat?: number, lng?: number) {
  // NextTrace serializes the Go zero value (0, 0) when GeoIP has no coordinates.
  if (lat === 0 && lng === 0) return
  if (lat !== undefined) {
    if (Math.abs(lat) > 90) invalid('Invalid latitude.')
    geo.latitude = lat
  }
  if (lng !== undefined) {
    if (Math.abs(lng) > 180) invalid('Invalid longitude.')
    geo.longitude = lng
  }
}

function enrich(responder: Endpoint, data: JsonObject) {
  const path = optionalString(data.asnumber, 'asnumber')
  if (path) responder.asns = asns(path)
  const geo: GeoLocation = {}
  const names = {
    country: 'country',
    prov: 'region',
    city: 'city',
    district: 'district',
    country_en: 'countryEn',
    prov_en: 'regionEn',
    city_en: 'cityEn',
  } as const
  for (const [key, name] of Object.entries(names)) {
    const value = optionalString(data[key], key)
    if (value) geo[name] = value
  }
  coordinates(
    geo,
    data.lat == null ? undefined : finite(data.lat, 'lat'),
    data.lng == null ? undefined : finite(data.lng, 'lng'),
  )
  if (Object.keys(geo).length) responder.geo = geo
  const fields = {
    owner: 'organization',
    isp: 'isp',
    domain: 'domain',
    whois: 'whois',
    prefix: 'prefix',
    source: 'geoProvider',
  } as const
  for (const [key, name] of Object.entries(fields)) {
    const value = optionalString(data[key], key)
    if (value) responder[name] = value
  }
}

function probe(data: JsonObject): Probe {
  if (data.Success === false && data.Address === null) return { status: 'timeout' }
  if (data.Success !== true) invalid('Invalid NextTrace probe outcome.')
  const addr = object(data.Address, 'Address')
  const ip = string(addr.IP, 'IP')
  const zone = optionalString(addr.Zone, 'Zone')
  const host = optionalString(data.Hostname, 'Hostname')
  const address = zone ? `${ip}%${zone}` : ip
  const responder = endpoint(host ?? address, address)
  if (data.Geo != null) enrich(responder, object(data.Geo, 'Geo'))
  const rtt = finite(data.RTT, 'RTT')
  if (rtt < 0) invalid('Negative RTT.')
  const result: Probe = { status: 'reply', responder, rttMs: rtt / 1_000_000 }
  if (data.MPLS != null) {
    const labels = array(data.MPLS, 'MPLS', 256).map((value) => {
      const label = bracketLabel(string(value, 'MPLS label'))
      if (!label) invalid('Invalid MPLS label.')
      return label
    })
    if (labels.length) result.mpls = labels
  }
  return result
}

export function parseNextJson(input: JsonObject): Trace {
  const trace: Trace = { format: 'nexttrace-json', hops: [] }
  for (const bucket of array(input.Hops, 'Hops', 255)) {
    const attempts = array(bucket, 'hop attempts')
    if (!attempts.length) continue
    const ttl = finite(object(attempts[0], 'attempt').TTL, 'TTL')
    const hop = addHop(trace.hops, ttl)
    hop.probes = attempts.map((item) => {
      const attempt = object(item, 'attempt')
      if (attempt.TTL !== ttl) invalid('Inconsistent TTLs within a NextTrace hop.')
      return probe(attempt)
    })
  }
  const map = optionalString(input.TraceMapUrl, 'TraceMapUrl')
  if (map) trace.mapUrl = map
  if (input.StopReason != null) {
    const stop = object(input.StopReason, 'StopReason')
    trace.termination = { reason: string(stop.reason, 'reason'), ttl: finite(stop.hop, 'hop') }
    for (const key of ['responses', 'markers'] as const) {
      if (stop[key] != null)
        trace.termination[key] = array(stop[key], key).map((s) => string(s, key))
    }
  }
  return trace
}
