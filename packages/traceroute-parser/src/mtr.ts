import { addHop, asns, endpoint, type Line } from './common'
import { invalid, multiple } from './errors'
import { array, finite, type JsonObject, object, optionalString, string } from './structured'
import type { Endpoint, Hop, HopStatistics, Trace } from './types'

const columns = {
  'Loss%': 'lossPercent',
  Drop: 'dropped',
  Rcv: 'received',
  Snt: 'sent',
  Last: 'lastRttMs',
  Best: 'minRttMs',
  Avg: 'avgRttMs',
  Wrst: 'maxRttMs',
  StDev: 'stddevRttMs',
  Gmean: 'geometricMeanRttMs',
  Jttr: 'jitterMs',
  Javg: 'avgJitterMs',
  Jmax: 'maxJitterMs',
  Jint: 'interarrivalJitterMs',
} as const
type Column = keyof typeof columns

function isColumn(name: string): name is Column {
  return Object.hasOwn(columns, name)
}

function reportHeader(text: string) {
  const [host, source, ...fields] = text.trim().split(/\s+/)
  if (isGlobalpingTable(text))
    return {
      fields: ['Loss%', 'Drop', 'Rcv', 'Avg', 'StDev', 'Javg'] as Column[],
      source: undefined,
    }
  if (host === 'HOST:' && source && fields.length && fields.every(isColumn))
    return { source, fields }
}

export function isGlobalpingTable(header: string) {
  return /^Host\s+Loss%\s+Drop\s+Rcv\s+Avg\s+StDev\s+Javg$/.test(header.trim())
}

export function isMtrReport(lines: Line[]) {
  const first = lines[0]?.text.trim() ?? ''
  return !!reportHeader(first.startsWith('Start: ') ? (lines[1]?.text ?? '') : first)
}

export function setStatistic(
  stats: HopStatistics,
  key: keyof HopStatistics,
  value: unknown,
  line?: number,
) {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < 0 ||
    (key === 'lossPercent' && value > 100) ||
    (['sent', 'received', 'dropped'].includes(key) && !Number.isSafeInteger(value))
  )
    invalid(`Invalid statistic ${key}.`, line)
  stats[key] = value
}

function path(hop: Hop, host: string, asn?: string, line?: number) {
  if (host === '???') return
  if (/^\([^()]+\)$/.test(host)) {
    hop.annotation = host.slice(1, -1)
    return
  }
  const pair = /^(\S+?)(?:\s+\(([^()\s]+)\))?$/.exec(host)
  if (!pair) invalid('Invalid MTR host.', line)
  const responder = endpoint(pair[1], pair[2], line)
  if (asn && !/^(?:AS)?\?+$/.test(asn)) responder.asns = asns(asn)
  hop.responders ??= []
  hop.responders.push(responder)
  return responder
}

function textPath(hop: Hop, text: string, line: number) {
  const match = /^(?:(AS\S+(?:\s+\d+)*)(?:\s+))?(.+)$/i.exec(text)
  if (!match) invalid('Missing MTR host.', line)
  return path(hop, match[2], match[1], line)
}

export function bracketLabel(text: string) {
  const label = /^\[MPLS: Lbl (\d+),? TC (\d+),? S ([01]),? TTL (\d+)\]$/.exec(text)
  if (label)
    return {
      label: Number(label[1]),
      trafficClass: Number(label[2]),
      bottomOfStack: label[3] === '1',
      ttl: Number(label[4]),
    }
}

export function parseMtrReport(lines: Line[]): Trace {
  const trace: Trace = { format: 'mtr-report', hops: [] }
  let fields: Column[] | undefined
  let responder: Endpoint | undefined
  for (const { text, number } of lines) {
    const body = text.trim()
    if (body.startsWith('Start: ')) {
      if (trace.measuredAt || fields) multiple(number)
      trace.measuredAt = body.slice(7)
      continue
    }
    const header = reportHeader(body)
    if (header) {
      if (fields) multiple(number)
      fields = header.fields
      if (header.source) trace.source = endpoint(header.source, undefined, number)
      else trace.format = 'globalping-mtr'
      continue
    }
    if (!fields) invalid('Missing MTR column header.', number)
    const row = /^(\d+)\.(?:\|--)?\s+(.+)$/.exec(body)
    if (!row) {
      const hop = trace.hops.at(-1)
      if (!hop || !/^\s{4,}/.test(text)) invalid('Unexpected MTR report line.', number)
      const tail = body.replace(/^\|[\s|\x60+-]+/, '')
      const label = bracketLabel(tail)
      if (label && responder) {
        responder.mpls ??= []
        responder.mpls.push(label)
      } else responder = textPath(hop, tail, number)
      continue
    }
    const hop = addHop(trace.hops, Number(row[1]), number)
    if (trace.format === 'globalping-mtr' && row[2].endsWith('(waiting for reply)')) {
      textPath(hop, row[2], number)
      responder = undefined
      continue
    }
    const tokens = row[2].split(/\s+/)
    const values = tokens.splice(-fields.length)
    responder = textPath(hop, tokens.join(' '), number)
    const summary: HopStatistics = {}
    for (const [i, field] of fields.entries()) {
      if (values[i] === '-' || values[i] === '???') continue
      const token = field === 'Loss%' ? values[i].replace(/%$/, '') : values[i]
      if (!/^\d+(?:[.,]\d+)?$/.test(token)) invalid(`Invalid MTR column ${field}.`, number)
      setStatistic(summary, columns[field], Number(token.replace(',', '.')), number)
    }
    hop.summary = summary
  }
  return trace
}

export function parseMtrJson(input: JsonObject): Trace {
  const report = object(input.report, 'report')
  const metadata = object(report.mtr, 'report.mtr')
  const trace: Trace = { format: 'mtr-json', hops: [] }
  const src = optionalString(metadata.src, 'src')
  if (src) trace.source = endpoint(src)
  const dst = optionalString(metadata.dst, 'dst')
  if (dst) {
    trace.target = dst
    trace.destination = endpoint(dst)
  }
  if (metadata.tests != null) trace.testCycles = finite(metadata.tests, 'tests')
  if (metadata.tos != null) trace.typeOfService = finite(metadata.tos, 'tos')
  if (metadata.bitpattern != null) trace.bitPattern = string(metadata.bitpattern, 'bitpattern')
  if (metadata.psize != null) {
    const size = string(metadata.psize, 'psize')
    trace.packetSize = /^\d+$/.test(size) ? Number(size) : size
  }
  for (const item of array(report.hubs, 'hubs', 255)) {
    const hub = object(item, 'hub')
    const hop = addHop(trace.hops, finite(hub.count, 'count'))
    path(hop, string(hub.host, 'host'), optionalString(hub.ASN, 'ASN'))
    const summary: HopStatistics = {}
    for (const field of Object.keys(columns).filter(isColumn)) {
      if (hub[field] != null) setStatistic(summary, columns[field], hub[field])
    }
    hop.summary = summary
  }
  return trace
}
