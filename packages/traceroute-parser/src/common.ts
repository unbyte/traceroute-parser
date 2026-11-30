import { invalid, multiple, TraceParseError } from './errors'
import type { Endpoint, Hop } from './types'

export interface Line {
  number: number
  text: string
}

export function linesOf(input: string): Line[] {
  const lines: Line[] = []
  for (const [index, raw] of input.split(/\r\n?|\n/).entries()) {
    if (raw.length > 16384)
      throw new TraceParseError('input-too-large', 'Text line exceeds 16 KiB.', index + 1)
    // biome-ignore lint/suspicious/noControlCharactersInRegex: terminal colors begin with ESC.
    const text = raw.replace(/\u001b\[(?:[0-9;:]*m|H|2J)/g, '').trimEnd()
    if (text.trimStart()) lines.push({ number: index + 1, text })
  }
  return lines
}

function ipv4(value: string) {
  const octets = value.split('.')
  return (
    octets.length === 4 && octets.every((s) => /^(?:0|[1-9]\d{0,2})$/.test(s) && Number(s) < 256)
  )
}

export function isIP(value: string): boolean {
  if (!value.includes(':')) return ipv4(value)
  const [addr, zone, extra] = value.split('%')
  if (extra !== undefined || (zone !== undefined && !/^[\w.-]+$/.test(zone))) return false
  const sides = addr.split('::')
  if (sides.length > 2) return false
  const groups = sides.flatMap((side) => (side ? side.split(':') : []))
  let size = groups.length
  for (const [index, group] of groups.entries()) {
    if (/^[\da-f]{1,4}$/i.test(group)) continue
    if (index !== groups.length - 1 || !addr.endsWith(group) || !ipv4(group)) return false
    size++
  }
  return sides.length === 1 ? size === 8 : size < 8
}

export function endpoint(name: string, ip?: string, line?: number): Endpoint {
  if (ip !== undefined && !isIP(ip)) invalid('Expected a responder IP address.', line)
  if (isIP(name)) return ip && ip !== name ? { ip, hostname: name } : { ip: ip ?? name }
  if (!/^[\p{L}\p{N}_-][\p{L}\p{N}._-]*$/u.test(name) || /^[\d.]+$/.test(name))
    invalid('Invalid host or address.', line)
  return ip ? { hostname: name, ip } : { hostname: name }
}

export function asns(text: string) {
  return text
    .trim()
    .split(/[\s,;/]+/)
    .filter(Boolean)
    .map((token) => {
      const numeric = /^(?:AS)?(\d{1,10})$/i.exec(token)
      return numeric ? Number(numeric[1]) : token
    })
}

export function addHop(hops: Hop[], ttl: number, line?: number): Hop {
  if (!Number.isInteger(ttl) || ttl < 1 || ttl > 255)
    invalid('TTL must be between 1 and 255.', line)
  if (ttl <= (hops.at(-1)?.ttl ?? 0)) multiple(line)
  const hop = { ttl }
  hops.push(hop)
  return hop
}

export function decimal(text: string, line: number) {
  if (!/^-?\d+(?:\.\d+)?$/.test(text) || !Number.isFinite(Number(text)))
    invalid('Invalid numeric field.', line)
  return Number(text)
}
