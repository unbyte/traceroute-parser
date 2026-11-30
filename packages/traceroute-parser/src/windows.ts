import { addHop, decimal, endpoint, type Line } from './common'
import { invalid, multiple } from './errors'
import type { Probe, Trace } from './types'

export const windowsStart = /^(?:Tracing route to\s|通过最多\s*\d+\s*个跃点跟踪)/i
const englishHeader = /^Tracing route to (.+?)(?:\s+over a maximum of (\d+) hops:?)?$/i
const chineseHeader = /^通过最多\s*(\d+)\s*个跃点跟踪\s*到\s*(.+?)\s*的路由[：:]?$/

function windowsHost(text: string, line: number) {
  const match = /^(\S+?)(?:\s+\[([^\]]+)\])?$/.exec(text.trim())
  if (!match) invalid('Expected a host or a name followed by [address].', line)
  return { target: match[1], endpoint: endpoint(match[1], match[2], line) }
}

export function parseWindows(lines: Line[]): Trace {
  const trace: Trace = { format: 'tracert', hops: [] }
  for (let i = 0; i < lines.length; i++) {
    const { text, number } = lines[i]
    let body = text.trim()
    if (windowsStart.test(body)) {
      if (trace.target || trace.hops.length) multiple(number)
      if (/^(?:over a maximum|到\s*)/i.test(lines[i + 1]?.text.trim() ?? ''))
        body += ` ${lines[++i].text.trim()}`
      const en = englishHeader.exec(body)
      const zh = chineseHeader.exec(body)
      const target = en?.[1] ?? zh?.[2]
      if (!target) invalid('Incomplete tracert header.', number)
      const host = windowsHost(target, number)
      trace.target = host.target
      trace.destination = host.endpoint
      const max = en?.[2] ?? zh?.[1]
      if (max) trace.maxHops = decimal(max, number)
      continue
    }
    if (/^(Trace complete\.|跟踪完成。)$/i.test(body) && trace.hops.length && !trace.termination) {
      trace.termination = { reason: body }
      continue
    }
    const row = /^(\d+)\s+(.+)$/.exec(body)
    if (!row || trace.termination) invalid('Expected a tracert hop.', number)
    const hop = addHop(trace.hops, Number(row[1]), number)
    const samples: (number | '*' | '<1')[] = []
    const timing = /(\*|(<)?\s*(\d+)\s*ms)(?:\s+|$)/iy
    while (timing.lastIndex < row[2].length) {
      const offset = timing.lastIndex
      const token = timing.exec(row[2])
      if (!token) {
        timing.lastIndex = offset
        break
      }
      if (token[2] && token[3] !== '1') invalid('Unexpected tracert RTT bound.', number)
      samples.push(token[1] === '*' ? '*' : token[2] ? '<1' : decimal(token[3], number))
    }
    const tail = row[2].slice(timing.lastIndex)
    const report = /^(.+?) reports:\s*(.+)$/i.exec(tail)
    if (!samples.length && !report) invalid('Missing tracert timings.', number)
    if (samples.length + (report ? 1 : 0) > 3) invalid('Too many tracert attempts.', number)
    const host =
      !tail || /^(?:Request timed out\.|请求超时[。.]?)$/i.test(tail)
        ? undefined
        : windowsHost(report?.[1] ?? tail, number).endpoint
    hop.probes = samples.map((value): Probe => {
      if (value === '*') return { status: 'timeout' }
      if (!host) invalid('Missing tracert responder.', number)
      return value === '<1'
        ? { status: 'reply', responder: host, rttMs: 1, rttLessThan: true }
        : { status: 'reply', responder: host, rttMs: value }
    })
    if (report && host) hop.probes.push({ status: 'reply', responder: host, annotation: report[2] })
  }
  return trace
}
