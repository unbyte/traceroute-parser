import { invalid, TraceParseError } from './errors'

export type JsonObject = Record<string, unknown>

export function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function object(value: unknown, field: string): JsonObject {
  if (!isObject(value)) invalid(`Expected an object for ${field}.`)
  return value
}

export function array(value: unknown, field: string, max = 4096): unknown[] {
  if (!Array.isArray(value)) invalid(`Expected an array for ${field}.`)
  if (value.length > max)
    throw new TraceParseError('input-too-large', `${field} has too many entries.`)
  return value
}

export function string(value: unknown, field: string) {
  if (typeof value !== 'string') invalid(`Expected a string for ${field}.`)
  if (value.length > 16384)
    throw new TraceParseError('input-too-large', `${field} exceeds 16,384 characters.`)
  return value
}

export function optionalString(value: unknown, field: string) {
  return value == null || value === '' ? undefined : string(value, field)
}

export function finite(value: unknown, field: string) {
  if (typeof value !== 'number' || !Number.isFinite(value))
    invalid(`Expected a finite number for ${field}.`)
  return value
}

export const inputLimit = 1_048_576

/** Reads own JSON data properties without invoking getters, toJSON or array subclass methods. */
export function decodedInput(input: JsonObject): JsonObject {
  let remaining = inputLimit

  function consume(size: number) {
    remaining -= size
    if (remaining < 0)
      throw new TraceParseError('input-too-large', 'Decoded measurement exceeds the input limit.')
  }

  function property(source: object, key: string, depth: number): unknown {
    const field = Object.getOwnPropertyDescriptor(source, key)
    if (!field || !('value' in field)) invalid('Expected a JSON data property.')
    const value: unknown = field.value
    consume(key.length + 1)
    if (typeof value === 'string') consume(value.length)
    if (typeof value === 'number' && !Number.isFinite(value))
      invalid('Expected a finite JSON number.')
    if (value == null || ['number', 'boolean', 'string'].includes(typeof value)) return value
    if (depth > 64)
      throw new TraceParseError('input-too-large', 'Decoded measurement is too deeply nested.')
    if (Array.isArray(value)) {
      if (value.length > remaining)
        throw new TraceParseError('input-too-large', 'Decoded array exceeds the input limit.')
      const values: unknown[] = []
      for (let i = 0; i < value.length; i++) values.push(property(value, String(i), depth + 1))
      return values
    }
    if (isObject(value)) return record(value, depth + 1)
    invalid('Expected JSON-compatible measurement data.')
  }

  function record(source: JsonObject, depth: number) {
    const copy: JsonObject = Object.create(null)
    for (const key of Object.keys(source)) copy[key] = property(source, key, depth)
    return copy
  }

  return record(input, 0)
}
