import { addHop, asns, endpoint, isIP, type Line } from './common'
import { invalid, multiple } from './errors'
import { bracketLabel } from './mtr'
import { coordinates } from './nexttrace-json'
import { tableHeader, tableHops } from './nexttrace-table'
import type { Endpoint, GeoLocation, Hop, Probe, Trace } from './types'

const header =
  /^(?:traceroute to|(\S+) ->) (\S+?)(?: \((\S+)\))?, (\d+) hops max, ((?:random <= )?\d+) (byte packets|bytes payload)(?:, (ICMP|TCP|UDP) mode)?$/i
const banner = /^(?:NextTrace\s+v?\d|IP Geo Data Provider:|\[(?:NextTrace API|LeoMoeAPI)\]\s)/
const title = /^『([^』]+)』$/
const raw = /^\d{1,3}\|/
const classic = /^(\S+)(?:\s+\(([^()\s]+)\))?\s+(\d+(?:\.\d+)?)ms(?:\s+(.+))?$/
const group = /^(\S+)\s+(AS[^\s]+|\*)(?:\s+(.+))?$/

function rawSignature(body: string) {
  if (!raw.test(body)) return false
  const fields = body.split('|')
  return (fields.length === 12 && isIP(fields[1])) || /^\d{1,3}\|\*\|{6}$/.test(body)
}

export function nextFormat(lines: Line[]) {
  let index = 0
  while (
    index < lines.length &&
    (banner.test(lines[index].text.trim()) || title.test(lines[index].text.trim()))
  )
    index++
  const nav = header.exec(lines[index]?.text.trim() ?? '')
  const body = lines[index + (nav ? 1 : 0)]?.text.trim() ?? ''
  if (tableHeader.test(body)) return 'nexttrace-table'
  if (rawSignature(body)) return 'nexttrace-raw'
  if (nav && (nav[7] || nav[6] === 'bytes payload' || index > 0 || (nav[3] && !isIP(nav[3]))))
    return 'nexttrace'
  const row = /^\d+\s+(.+)$/.exec(body)?.[1] ?? ''
  const grouped = group.exec(row)
  if (grouped && isIP(grouped[1]) && grouped[2].startsWith('AS')) return 'nexttrace'
  if (classic.test(row) && /\bAS[\w/]+,/.test(row)) return 'nexttrace'
  return undefined
}

function numeric(text: string, line: number) {
  if (!/^-?\d+(?:\.\d+)?$/.test(text) || !Number.isFinite(Number(text)))
    invalid('Invalid numeric field.', line)
  return Number(text)
}

function rawProbe(fields: string[], line: number): Probe {
  if (fields.length === 8 && fields[1] === '*' && fields.slice(2).every((s) => !s))
    return { status: 'timeout' }
  if (fields.length !== 12) invalid('Expected twelve fields in a NextTrace RAW reply.', line)
  const [, ip, host, rtt, asn, country, region, city, district, owner, lat, lng] = fields
  const responder = endpoint(host || ip, ip, line)
  if (asn) responder.asns = asns(asn)
  if (owner) responder.organization = owner
  const geo: GeoLocation = {}
  if (country) geo.country = country
  if (region) geo.region = region
  if (city) geo.city = city
  if (district) geo.district = district
  coordinates(geo, lat ? numeric(lat, line) : undefined, lng ? numeric(lng, line) : undefined)
  if (Object.keys(geo).length) responder.geo = geo
  const rttMs = numeric(rtt, line)
  if (rttMs < 0) invalid('Negative RTT.', line)
  return { status: 'reply', responder, rttMs }
}

function classicProbe(match: RegExpExecArray, line: number): Probe {
  const [, name, ip, rtt, tail] = match
  const responder = endpoint(name, ip ?? name, line)
  let description = tail ?? ''
  const labels = []
  const labelOffset = description.indexOf('[MPLS:')
  if (labelOffset >= 0) {
    for (const token of description.slice(labelOffset).split(/(?<=\])\s+/)) {
      const label = bracketLabel(token)
      if (!label) invalid('Invalid MPLS label.', line)
      labels.push(label)
    }
    description = description.slice(0, labelOffset).trimEnd()
  }
  const metadata = /^(AS[^,\s]+|\*)(?:,\s*(.*))?$/.exec(description)
  if (metadata) {
    if (metadata[1] !== '*') responder.asns = asns(metadata[1])
    description = metadata[2] ?? ''
  }
  if (description) responder.description = description
  const reply: Probe = { status: 'reply', responder, rttMs: numeric(rtt, line) }
  if (labels.length) reply.mpls = labels
  return reply
}

function groupTimings(body: string, responder: Endpoint, line: number): Probe[] {
  const series = body.split('/').map((value) => value.trim())
  const first = /^(?:(\S+)\s+)?(\*|\d+(?:\.\d+)?)\s*ms$/.exec(series[0])
  if (!first) invalid('Expected a NextTrace timing line.', line)
  if (first[1]) Object.assign(responder, endpoint(first[1], responder.ip, line))
  series[0] = `${first[2]} ms`
  return series.map((time) => {
    if (/^\*\s*ms$/.test(time)) return { status: 'timeout' }
    const match = /^(\d+(?:\.\d+)?)\s*ms$/.exec(time)
    if (!match) invalid('Invalid NextTrace timing.', line)
    return { status: 'reply', responder, rttMs: numeric(match[1], line) }
  })
}

function terminalHops(lines: Line[]) {
  const hops: Hop[] = []
  let hop: Hop | undefined
  let responder: Endpoint | undefined
  for (let i = 0; i < lines.length; i++) {
    const { text, number } = lines[i]
    const body = text.trim()
    const row = /^(\d+)\s+(.+)$/.exec(body)
    if (row) {
      hop = addHop(hops, Number(row[1]), number)
      responder = undefined
    } else if (!/^\s/.test(text)) invalid('Expected an indented continuation.', number)
    if (!hop) invalid('Missing NextTrace hop number.', number)
    const content = row?.[2] ?? body
    if (content === '*') {
      if (row && !text.includes('\t')) hop.unanswered = true
      else {
        hop.probes ??= []
        hop.probes.push({ status: 'timeout' })
      }
      continue
    }
    const single = classic.exec(content)
    if (single) {
      hop.probes ??= []
      hop.probes.push(classicProbe(single, number))
      continue
    }
    const label = bracketLabel(content)
    if (label && responder) {
      responder.mpls ??= []
      responder.mpls.push(label)
      continue
    }
    const meta = group.exec(content)
    if (!meta || !isIP(meta[1])) invalid('Expected a NextTrace responder.', number)
    responder = { ip: meta[1] }
    if (meta[2] !== '*') responder.asns = asns(meta[2])
    const description = /^(?:\[([^\]]+)\]\s*)?(.*)$/.exec(meta[3] ?? '')
    if (description?.[1]) responder.whois = description[1]
    if (description?.[2]) responder.description = description[2]
    const timing = lines[++i]
    if (!timing) invalid('Missing NextTrace timing line.', number)
    hop.probes ??= []
    for (const probe of groupTimings(timing.text.trim(), responder, timing.number))
      hop.probes.push(probe)
  }
  return hops
}

function rawHops(lines: Line[]) {
  const hops: Hop[] = []
  let hop: Hop | undefined
  for (const { text, number } of lines) {
    const body = text.trim()
    if (!raw.test(body)) invalid('Expected a NextTrace RAW row.', number)
    const fields = body.split('|')
    if (hop?.ttl !== Number(fields[0])) hop = addHop(hops, Number(fields[0]), number)
    hop.probes ??= []
    hop.probes.push(rawProbe(fields, number))
  }
  return hops
}

export function parseNextText(
  lines: Line[],
  format: 'nexttrace' | 'nexttrace-raw' | 'nexttrace-table',
): Trace {
  const trace: Trace = { format, hops: [] }
  const rows: Line[] = []
  for (const line of lines) {
    const { number, text } = line
    const body = text.trim()
    if (banner.test(body) || title.test(body)) {
      if (rows.length || trace.target) multiple(number)
      if (body.startsWith('IP Geo Data Provider:')) trace.geoProvider = body.slice(21).trim()
      if (title.test(body)) trace.targetLabel = body.slice(1, -1).trim()
      continue
    }
    const nav = header.exec(body)
    if (nav) {
      if (trace.target || rows.length) multiple(number)
      trace.target = nav[3] ?? nav[2]
      trace.destination = endpoint(trace.target, nav[2], number)
      if (nav[1]) trace.source = endpoint(nav[1], undefined, number)
      trace.maxHops = Number(nav[4])
      if (nav[6] === 'bytes payload') trace.payloadSize = Number(nav[5])
      else trace.packetSize = nav[5].startsWith('random') ? nav[5] : Number(nav[5])
      if (nav[7]) trace.protocol = nav[7].toLowerCase() as Trace['protocol']
      continue
    }
    const stop = /^Trace Stopped: (.+?) at Hop (\d+)(.*)$/.exec(body)
    if (rows.length && stop && !trace.termination) {
      trace.termination = { reason: stop[1], ttl: Number(stop[2]) }
      if (stop[3].trim()) trace.termination.detail = stop[3].trim()
      continue
    }
    if (rows.length && body.startsWith('MapTrace URL: ') && !trace.mapUrl) {
      trace.mapUrl = body.slice(14)
      continue
    }
    if (trace.termination || trace.mapUrl) invalid('Unexpected text after the measurement.', number)
    rows.push(line)
  }
  switch (format) {
    case 'nexttrace-table':
      trace.hops = tableHops(rows)
      break
    case 'nexttrace-raw':
      trace.hops = rawHops(rows)
      break
    case 'nexttrace':
      trace.hops = terminalHops(rows)
      break
  }
  return trace
}
