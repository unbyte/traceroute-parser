import { type Line, linesOf } from './common'
import { invalid, TraceParseError } from './errors'
import { globalpingFormat, parseGlobalping } from './globalping'
import { isGlobalpingTable, isMtrReport, parseMtrJson, parseMtrReport } from './mtr'
import { nextFormat, parseNextText } from './nexttrace'
import { isNextJson, parseNextJson } from './nexttrace-json'
import { decodedInput, inputLimit, isObject, type JsonObject } from './structured'
import type { Trace, TraceFormat } from './types'
import { parseUnix, unixHeader, unixWarning } from './unix'
import { parseWindows, windowsStart } from './windows'

export { TraceParseError, type TraceParseErrorCode } from './errors'
export type * from './types'

function prepare(input: unknown) {
  if (typeof input !== 'string') return isObject(input) ? decodedInput(input) : undefined
  if (input.length > inputLimit)
    throw new TraceParseError('input-too-large', 'Input exceeds 1,048,576 characters.')
  if (input.trimStart().startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(input.trimStart())
      return isObject(parsed) ? parsed : undefined
    } catch {
      invalid('Malformed JSON measurement.')
    }
  }
  return linesOf(input)
}

function recognize(input: Line[] | JsonObject | undefined): TraceFormat | undefined {
  if (!input) return undefined
  if (!Array.isArray(input)) {
    const globalping = globalpingFormat(input)
    if (globalping) return globalping
    if (isNextJson(input)) return 'nexttrace-json'
    if (isObject(input.report) && isObject(input.report.mtr) && Array.isArray(input.report.hubs))
      return 'mtr-json'
    return undefined
  }
  const lines = input
  const next = nextFormat(lines)
  if (next) return next
  if (isGlobalpingTable(lines[0]?.text ?? '')) return 'globalping-mtr'
  if (isMtrReport(lines)) return 'mtr-report'
  const first = lines[0]?.text.trim() ?? ''
  if (windowsStart.test(first)) return 'tracert'
  if (
    unixHeader.test(first) ||
    (unixWarning.test(first) && unixHeader.test(lines[1]?.text.trim() ?? ''))
  )
    return 'traceroute'
  return undefined
}

/**
 * Identifies supported terminal text, JSON text or a decoded JSON object by its signature.
 * Returns undefined when the signature is missing or input exceeds the parser’s limits.
 * Call parse to validate the complete measurement.
 */
export function detect(input: unknown): TraceFormat | undefined {
  try {
    return recognize(prepare(input))
  } catch (error) {
    if (error instanceof TraceParseError) return undefined
    throw error
  }
}

/**
 * Parses one measurement, including captures that begin or end between hops.
 * Supply a format for headerless probe rows. MTR text requires its column header.
 * For Globalping, pass a finished result, an individual results[i], or a one-result envelope.
 * Text is limited to 1,048,576 UTF-16 code units and 16,384 per terminal line.
 * Decoded JSON data has a comparable size budget and a nesting limit of 64.
 * Inspect diagnostics for omissions recovered from a partial capture.
 * Throws TraceParseError for unknown formats, malformed input or multiple measurements.
 */
export function parse(input: unknown, options?: { format?: TraceFormat }): Trace {
  const prepared = prepare(input)
  const format = options?.format ?? recognize(prepared)
  if (format === 'globalping-traceroute' || format === 'globalping-mtr') {
    if (isObject(prepared)) return withHops(parseGlobalping(prepared, format))
    if (
      Array.isArray(prepared) &&
      format === 'globalping-mtr' &&
      isGlobalpingTable(prepared[0]?.text ?? '')
    )
      return withHops(parseMtrReport(prepared))
    invalid('Expected a Globalping probe result.')
  }
  if (format === 'nexttrace-json') {
    if (!isObject(prepared)) invalid('Expected a NextTrace JSON result.')
    return withHops(parseNextJson(prepared))
  }
  if (format === 'mtr-json') {
    if (!isObject(prepared)) invalid('Expected an MTR JSON report.')
    return withHops(parseMtrJson(prepared))
  }
  const lines = Array.isArray(prepared) ? prepared : []
  let trace: Trace
  switch (format) {
    case 'nexttrace':
    case 'nexttrace-table':
    case 'nexttrace-raw':
      trace = parseNextText(lines, format)
      break
    case 'mtr-report':
      trace = parseMtrReport(lines)
      break
    case 'traceroute':
      trace = parseUnix(lines)
      break
    case 'tracert':
      trace = parseWindows(lines)
      break
    default:
      throw new TraceParseError('unknown-format', 'Unrecognized measurement format.')
  }
  return withHops(trace)
}

function withHops(trace: Trace) {
  if (!trace.hops.length) invalid('The measurement contains no hops.')
  return trace
}
