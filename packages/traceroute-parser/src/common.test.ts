import { expect, it } from 'vitest'
import { addHop, isIP, linesOf } from './common'

it('keeps indentation and original line numbers when removing terminal formatting', () => {
  expect(linesOf('\r\n\x1b[H\x1b[2JHop\r\n\r\n  \x1b[32mAS64512\x1b[0m  \n')).toEqual([
    { number: 2, text: 'Hop' },
    { number: 4, text: '  AS64512' },
  ])
})

it('reports the original line number for an oversized terminal line', () => {
  expect(() => linesOf(`\n${'x'.repeat(16_385)}`)).toThrowError(
    expect.objectContaining({ code: 'input-too-large', line: 2 }),
  )
})

it.each([
  ['fe80::1%en0', true],
  ['::ffff:192.0.2.1', true],
  [':::::', false],
  ['::ffff:192.0.2.256', false],
])('recognizes %s as an IP address only when valid', (address, valid) => {
  expect(isIP(address)).toBe(valid)
})

it.each([3, 4])('rejects TTL %i after TTL 4', (ttl) => {
  expect(() => addHop([{ ttl: 4 }], ttl, 7)).toThrowError(
    expect.objectContaining({ code: 'multiple-measurements', line: 7 }),
  )
})
