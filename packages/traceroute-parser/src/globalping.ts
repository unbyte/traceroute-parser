import { addHop, endpoint, type Line, linesOf } from './common'
import { invalid, multiple, TraceParseError } from './errors'
import { isGlobalpingTable, parseMtrReport, setStatistic } from './mtr'
import {
  array,
  finite,
  isObject,
  type JsonObject,
  object,
  optionalString,
  string,
} from './structured'
import type { Endpoint, GeoLocation, HopStatistics, MeasurementSource, Probe, Trace } from './types'
import { parseUnix, unixHeader } from './unix'

type Format = 'globalping-traceroute' | 'globalping-mtr'

function rawFormat(first: string): Format | undefined {
  if (unixHeader.test(first)) return 'globalping-traceroute'
  if (isGlobalpingTable(first)) return 'globalping-mtr'
  return undefined
}

export function globalpingFormat(input: JsonObject): Format | undefined {
  if ('results' in input) {
    if (!Array.isArray(input.results)) return undefined
    if (input.type === 'mtr') return 'globalping-mtr'
    if (input.type === 'traceroute') return 'globalping-traceroute'
    return undefined
  }
  const result = 'result' in input ? input.result : input
  if (!isObject(result) || result.status !== 'finished') return undefined
  if (Array.isArray(result.hops) && 'resolvedAddress' in result) {
    const first = result.hops[0]
    if (isObject(first) && Array.isArray(first.timings) && 'resolvedAddress' in first) {
      return 'stats' in first || 'asn' in first ? 'globalping-mtr' : 'globalping-traceroute'
    }
  }
  if (typeof result.rawOutput === 'string')
    return rawFormat(
      result.rawOutput
        .slice(0, 16384)
        .split(/[\r\n]/, 1)[0]
        .trim(),
    )
  return undefined
}

function resolved(data: JsonObject): Endpoint | undefined {
  const ip = optionalString(data.resolvedAddress, 'resolvedAddress')
  const hostname = optionalString(data.resolvedHostname, 'resolvedHostname')
  if (ip) return endpoint(hostname ?? ip, ip)
  if (hostname) return { hostname }
}

function probeSource(data: JsonObject) {
  const source: MeasurementSource = {}
  const geo: GeoLocation = {}
  for (const field of ['continent', 'region', 'country', 'state', 'city'] as const) {
    const value = optionalString(data[field], field)
    if (value) geo[field] = value
  }
  for (const field of ['latitude', 'longitude'] as const) {
    if (data[field] != null) geo[field] = finite(data[field], field)
  }
  if (Object.keys(geo).length) source.geo = geo
  if (data.asn != null) source.asns = [asn(data.asn)]
  if (data.network != null) source.organization = string(data.network, 'network')
  for (const key of ['tags', 'resolvers'] as const) {
    if (data[key] != null) source[key] = array(data[key], key).map((value) => string(value, key))
  }
  return source
}

function asn(value: unknown) {
  const n = finite(value, 'asn')
  if (!Number.isInteger(n) || n < 0 || n > 4294967295) invalid('Invalid ASN.')
  return n
}

const stats = {
  total: 'sent',
  rcv: 'received',
  drop: 'dropped',
  loss: 'lossPercent',
  min: 'minRttMs',
  max: 'maxRttMs',
  avg: 'avgRttMs',
  stDev: 'stddevRttMs',
  jMin: 'minJitterMs',
  jAvg: 'avgJitterMs',
  jMax: 'maxJitterMs',
} as const

function structuredHops(result: JsonObject, format: Format) {
  const trace: Trace = { format, hops: [] }
  for (const [index, value] of array(result.hops, 'hops', 255).entries()) {
    const data = object(value, 'hop')
    if (!('resolvedAddress' in data) || !('resolvedHostname' in data))
      invalid('Missing resolved hop fields.')
    const hop = addHop(trace.hops, index + 1)
    let responder = resolved(data)
    if (format === 'globalping-mtr') {
      const summary: HopStatistics = {}
      const metrics = object(data.stats, 'stats')
      for (const [field, key] of Object.entries(stats)) {
        if (metrics[field] != null) setStatistic(summary, key, metrics[field])
      }
      hop.summary = summary
      const path = array(data.asn, 'asn').map(asn)
      if (path.length) {
        responder ??= {}
        responder.asns = path
      }
      if (responder) hop.responders = [responder]
    } else if ('asn' in data || 'stats' in data)
      invalid('Unexpected MTR statistics in a traceroute result.')
    hop.probes = array(data.timings, 'timings').map((item): Probe => {
      const rttMs = finite(object(item, 'timing').rtt, 'rtt')
      if (rttMs < 0 || !responder) invalid('Invalid probe reply.')
      return { status: 'reply', responder, rttMs }
    })
    if (responder && !hop.probes.length && !hop.responders) hop.responders = [responder]
  }
  return trace
}

function reconcileTimings(trace: Trace, raw: Trace) {
  trace.maxHops = raw.maxHops
  trace.packetSize = raw.packetSize
  // The API lists one responder per TTL and omits stars. Native text can disambiguate matching samples.
  for (const hop of raw.hops) {
    const structured = trace.hops[hop.ttl - 1]
    const samples = structured?.probes
    const replies = hop.probes?.filter((p) => p.status === 'reply') ?? []
    if (!samples || !hop.probes || replies.length !== samples.length) continue
    if (!replies.every((p, i) => samples[i].status === 'reply' && p.rttMs === samples[i].rttMs))
      continue
    const first = samples[0]
    if (first?.status === 'reply' && first.responder.ip !== replies[0].responder.ip) continue
    for (const reply of replies) {
      if (
        first?.status === 'reply' &&
        first.responder.ip === reply.responder.ip &&
        first.responder.hostname
      )
        reply.responder.hostname ??= first.responder.hostname
    }
    structured.probes = hop.probes
  }
}

function nativeRaw(raw: unknown, format: Format, required: boolean) {
  if (raw == null || raw === '') return undefined
  if (typeof raw !== 'string') invalid('Expected a string for rawOutput.')
  if (raw.length > 2 ** 20)
    throw new TraceParseError(
      'input-too-large',
      'Globalping rawOutput exceeds 1,048,576 characters.',
    )
  const lines: Line[] = linesOf(raw)
  if (rawFormat(lines[0]?.text.trim() ?? '') !== format) return undefined
  try {
    return format === 'globalping-mtr' ? parseMtrReport(lines) : parseUnix(lines)
  } catch (error) {
    if (required || !(error instanceof TraceParseError) || error.code !== 'invalid-input')
      throw error
    return undefined
  }
}

export function parseGlobalping(input: JsonObject, format: Format): Trace {
  let item = input
  const envelope = 'results' in input ? input : undefined
  if (envelope) {
    const expected = format === 'globalping-mtr' ? 'mtr' : 'traceroute'
    if (envelope.type !== expected || envelope.status !== 'finished')
      invalid(`Expected a finished ${expected} measurement.`)
    const results = envelope.results
    if (!Array.isArray(results) || !results.length) invalid('Missing Globalping probe results.')
    if (results.length > 1) multiple()
    item = object(results[0], 'results[0]')
    if (!isObject(item.result)) invalid('Missing Globalping result.')
  }
  const result = 'result' in item ? object(item.result, 'result') : item
  if (result.status !== 'finished') invalid('Expected a finished Globalping probe result.')
  const hasHops = result.hops !== undefined
  const raw =
    !hasHops || format === 'globalping-traceroute'
      ? nativeRaw(result.rawOutput, format, !hasHops)
      : undefined
  let trace: Trace
  if (hasHops) {
    trace = structuredHops(result, format)
    if (raw) reconcileTimings(trace, raw)
  } else {
    if (!raw) invalid('Missing structured hops or recognizable raw output.')
    trace = { ...raw, format }
    delete trace.target
  }
  const destination = resolved(result)
  if (destination) trace.destination = destination
  if (item.probe !== undefined) trace.source = probeSource(object(item.probe, 'probe'))
  if (envelope) {
    trace.target = optionalString(envelope.target, 'target')
    trace.requestedAt = optionalString(envelope.createdAt, 'createdAt')
    if (envelope.measurementOptions != null) {
      const options = object(envelope.measurementOptions, 'measurementOptions')
      const protocol = optionalString(options.protocol, 'protocol')?.toLowerCase()
      if (protocol === 'tcp' || protocol === 'udp' || protocol === 'icmp') trace.protocol = protocol
    }
  }
  return trace
}
