import { addHop, asns, decimal, endpoint, type Line } from './common'
import { invalid, multiple } from './errors'
import type { Hop } from './types'

export const tableHeader = /^Hop\s+IP\s+La(?:n)?tency\s+ASN\s+Location\s+Owner$/

export function tableHops(lines: Line[]): Hop[] {
  const heading = lines[0]?.text ?? ''
  if (!tableHeader.test(heading)) invalid('Missing NextTrace table header.', lines[0]?.number)
  const offsets = Array.from(heading.matchAll(/\S+/g), (match) => match.index)
  const hops: Hop[] = []
  for (const { text, number } of lines.slice(1)) {
    if (tableHeader.test(text)) multiple(number)
    // The upstream table printer measures columns in Unicode code points before applying color.
    const characters = Array.from(text)
    const [ttl, address, time, asn, location, owner] = offsets.map((start, i) =>
      characters
        .slice(start, offsets[i + 1])
        .join('')
        .trim(),
    )
    const hop = ttl ? addHop(hops, decimal(ttl, number), number) : hops.at(-1)
    if (!hop) invalid('Missing TTL for a table row.', number)
    hop.probes ??= []
    if (address === '*' && !time && !asn && !location && !owner) {
      hop.probes.push({ status: 'timeout' })
      continue
    }
    const host = /^(\S+)(?:\s+\((\S+)\))?$/.exec(address)
    const timing = /^(\d+(?:\.\d+)?)ms$/.exec(time)
    if (!host || !timing) invalid('Invalid NextTrace table row.', number)
    const responder = endpoint(host[1], host[2] ?? host[1], number)
    if (asn) responder.asns = asns(asn)
    if (location) {
      const parts = location.split(', ').reverse()
      if (parts.length <= 3) {
        const [country, region, city] = parts
        responder.geo = { country, region: region || undefined, city }
      } else responder.description = location
    }
    if (owner) responder.organization = owner
    hop.probes.push({ status: 'reply', responder, rttMs: decimal(timing[1], number) })
  }
  return hops
}
