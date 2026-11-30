import { addHop, asns, endpoint, type Line } from './common'
import { invalid, multiple } from './errors'
import type { Endpoint, MplsLabel, Probe, Trace } from './types'

export const unixHeader =
  /^traceroute6? to (\S+)(?:\s+\(([^()\s]+)\))?(?: from (\S+?))?, (\d+) hops max, (\d+) byte packets$/i
export const unixWarning = /^traceroute6?: Warning: \S+ has multiple addresses; using \S+$/i

function probes(body: string, line: number): Probe[] {
  const tokens = body.match(/\[[^\][\r\n]*\]|<MPLS:[^>\s]+>|\S+/g) ?? []
  const result: Probe[] = []
  let responder: Endpoint | undefined
  let mpls: MplsLabel[] | undefined
  let i = 0
  while (i < tokens.length) {
    if (tokens[i] === '*') {
      result.push({ status: 'timeout' })
      i++
      continue
    }
    let prefix: string | undefined
    if (tokens[i].startsWith('[')) prefix = tokens[i++].slice(1, -1)
    if (!/^\d+(?:[.,]\d+)?(?:ms|us|µs|μs)?$/.test(tokens[i] ?? '') || prefix !== undefined) {
      const name = tokens[i++]
      if (!name) invalid('Missing responder.', line)
      const ip = /^\(([^()]+)\)$/.exec(tokens[i] ?? '')?.[1]
      if (ip) i++
      responder = endpoint(name, ip, line)
      const path = prefix ?? (tokens[i]?.startsWith('[') ? tokens[i++].slice(1, -1) : undefined)
      if (path) responder.asns = asns(path)
      mpls = undefined
      if (tokens[i]?.startsWith('<MPLS:')) {
        mpls = tokens[i++]
          .slice(6, -1)
          .split('/')
          .map((label) => {
            const fields = /^L=(\d+),E=(\d+),S=([01]),T=(\d+)$/.exec(label)
            if (!fields) invalid('Invalid MPLS label.', line)
            return {
              label: Number(fields[1]),
              trafficClass: Number(fields[2]),
              bottomOfStack: fields[3] === '1',
              ttl: Number(fields[4]),
            }
          })
      }
    }
    const time = /^(\d+(?:[.,]\d+)?)(ms|us|µs|μs)?$/.exec(tokens[i++] ?? '')
    if (!time || !responder) invalid('Expected a responder and probe timing.', line)
    const unit = time[2] ?? tokens[i++]
    if (!/^(ms|us|µs|μs)$/.test(unit)) invalid('Unknown RTT unit.', line)
    const rttMs = Number(time[1].replace(',', '.')) / (unit === 'ms' ? 1 : 1000)
    if (!Number.isFinite(rttMs)) invalid('Invalid RTT.', line)
    const reply: Probe = { status: 'reply', responder, rttMs }
    if (mpls) reply.mpls = mpls
    if (/^!(?:[\w<>-]+)?$/.test(tokens[i] ?? '')) reply.annotation = tokens[i++]
    result.push(reply)
  }
  return result
}

export function parseUnix(lines: Line[]): Trace {
  const trace: Trace = { format: 'traceroute', hops: [] }
  let parts: string[] = []
  let rowLine = 0
  function finishHop() {
    const hop = trace.hops.at(-1)
    if (hop) hop.probes = probes(parts.join(' '), rowLine)
    parts = []
  }
  for (const { text, number } of lines) {
    const header = unixHeader.exec(text.trim())
    if (header) {
      if (trace.target || trace.hops.length) multiple(number)
      trace.target = header[1]
      trace.destination = endpoint(header[1], header[2], number)
      if (header[3]) trace.source = endpoint(header[3], undefined, number)
      trace.maxHops = Number(header[4])
      trace.packetSize = Number(header[5])
      continue
    }
    if (
      !trace.hops.length &&
      (unixWarning.test(text) || /^Skipping \d+ intermediate hops$/.test(text))
    )
      continue
    const row = /^\s*(\d+)\s+(.+)$/.exec(text)
    if (row && !/^(?:ms|us|µs|μs)\b/.test(row[2])) {
      finishHop()
      addHop(trace.hops, Number(row[1]), number)
      rowLine = number
      parts.push(row[2])
    } else if (/^\s/.test(text) && trace.hops.length) {
      parts.push(text.trim())
    } else {
      invalid('Expected a traceroute hop.', number)
    }
  }
  finishHop()
  return trace
}
