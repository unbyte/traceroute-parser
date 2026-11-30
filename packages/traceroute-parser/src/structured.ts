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
