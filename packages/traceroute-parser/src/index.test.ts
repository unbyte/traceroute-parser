import { expect, it } from 'vitest'
import { detect, parse, TraceParseError } from './index'

const header = 'traceroute to target.example (192.0.2.1), 30 hops max, 60 byte packets'

it('uses explicit selection for a headerless, partially captured trace', () => {
  const input = '8 gateway 4 ms\n10 *'
  expect(detect(input)).toBeUndefined()
  expect(parse(input, { format: 'traceroute' }).hops.map((h) => h.ttl)).toEqual([8, 10])
})

it.each(['', 'AS9929 CN2 GIA', '1. 192.0.2.1', '{"ip":"192.0.2.1"}'])(
  'rejects unknown input %j',
  (input) => {
    expect(detect(input)).toBeUndefined()
    expect(() => parse(input)).toThrow(TraceParseError)
  },
)

it.each([
  [`${header}\n1 *\n${header}\n1 *`, 'multiple-measurements'],
  [`${header}\n4 *\n3 *`, 'multiple-measurements'],
  [`${header}\n1 *\nSpeed Test: 12 Mbps`, 'invalid-input'],
  [`Benchmark report\n${header}\n1 *`, 'unknown-format'],
  [`${header}\n1 192.0.2.1 hi`, 'invalid-input'],
  [`${header}\n1 ::::: 1 ms`, 'invalid-input'],
  [header, 'invalid-input'],
  [' '.repeat(2 ** 20 + 1), 'input-too-large'],
])('rejects misleading, ambiguous or unusable captures (%#)', (input, code) => {
  expect(() => parse(input)).toThrowError(expect.objectContaining({ code }))
})
