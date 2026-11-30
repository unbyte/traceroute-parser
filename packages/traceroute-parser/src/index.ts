import { type Line, linesOf } from './common'
import { invalid, TraceParseError } from './errors'
import type { Trace, TraceFormat } from './types'
import { parseUnix, unixHeader, unixWarning } from './unix'
import { parseWindows, windowsStart } from './windows'

export { TraceParseError, type TraceParseErrorCode } from './errors'
export type * from './types'

function prepare(input: unknown) {
  if (typeof input !== 'string') return []
  if (input.length > 2 ** 20)
    throw new TraceParseError('input-too-large', 'Input exceeds 1,048,576 characters.')
  return linesOf(input)
}

function recognize(lines: Line[]): TraceFormat | undefined {
  const first = lines[0]?.text.trim() ?? ''
  if (windowsStart.test(first)) return 'tracert'
  if (
    unixHeader.test(first) ||
    (unixWarning.test(first) && unixHeader.test(lines[1]?.text.trim() ?? ''))
  )
    return 'traceroute'
  return undefined
}

/** Recognizes a measurement signature. Returns undefined for unknown or oversized input. */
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
 * Supply a format for text that lacks an identifying header.
 * Throws TraceParseError for unknown formats, malformed input or multiple measurements.
 */
export function parse(input: unknown, options?: { format?: TraceFormat }): Trace {
  const lines = prepare(input)
  const format = options?.format ?? recognize(lines)
  let trace: Trace
  switch (format) {
    case 'traceroute':
      trace = parseUnix(lines)
      break
    case 'tracert':
      trace = parseWindows(lines)
      break
    default:
      throw new TraceParseError('unknown-format', 'Unrecognized measurement format.')
  }
  if (!trace.hops.length) invalid('The measurement contains no hops.')
  return trace
}
