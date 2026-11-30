/** Machine-readable reasons why a single measurement could not be returned. */
export type TraceParseErrorCode =
  | 'unknown-format'
  | 'invalid-input'
  | 'multiple-measurements'
  | 'input-too-large'

/** A parsing failure. Text diagnostics include a one-based line number when available. */
export class TraceParseError extends Error {
  constructor(
    readonly code: TraceParseErrorCode,
    message: string,
    readonly line?: number,
  ) {
    super(line === undefined ? message : `Line ${line}: ${message}`)
    this.name = 'TraceParseError'
  }
}

export function invalid(message: string, line?: number): never {
  throw new TraceParseError('invalid-input', message, line)
}

export function multiple(line?: number): never {
  throw new TraceParseError('multiple-measurements', 'Supply one measurement at a time.', line)
}
