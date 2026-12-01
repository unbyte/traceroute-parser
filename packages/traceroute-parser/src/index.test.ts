import { expect, it } from 'vitest'
import { detect, parse, TraceParseError } from './index'

it.each(['', 'AS9929 CN2 GIA', '1. 192.0.2.1', '{"ip":"192.0.2.1"}'])(
  'requires a recognizable measurement signature for %j',
  (input) => {
    expect(detect(input)).toBeUndefined()
    expect(() => parse(input)).toThrowError(expect.objectContaining({ code: 'unknown-format' }))
  },
)

it('only recognizes a Unix header at the start of a measurement', () => {
  const input = 'Benchmark report\ntraceroute to dst (192.0.2.1), 30 hops max, 60 byte packets\n1 *'
  expect(detect(input)).toBeUndefined()
})

it('recognizes a header but requires at least one hop to parse', () => {
  const input = 'Tracing route to 192.0.2.1'
  expect(detect(input)).toBe('tracert')
  expect(() => parse(input)).toThrowError(expect.objectContaining({ code: 'invalid-input' }))
})

it('reports malformed JSON as a typed parse error', () => {
  const input = '{"report":'
  expect(detect(input)).toBeUndefined()
  expect(() => parse(input)).toThrowError(TraceParseError)
  expect(() => parse(input)).toThrowError(expect.objectContaining({ code: 'invalid-input' }))
})

it('applies the text size limit before attempting recognition', () => {
  const input = ' '.repeat(1_048_577)
  expect(detect(input)).toBeUndefined()
  expect(() => parse(input)).toThrowError(expect.objectContaining({ code: 'input-too-large' }))
})
