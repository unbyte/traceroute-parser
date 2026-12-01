import { expect, it } from 'vitest'
import { nextFormat, parseNextText } from './nexttrace'

it('recognizes a headerless RAW reply by its pipe-delimited fields', () => {
  expect(nextFormat([{ number: 1, text: '3|192.0.2.2|gw|1.23|64512||||||0|0' }])).toBe(
    'nexttrace-raw',
  )
  expect(nextFormat([{ number: 1, text: '3|192.0.2.2|gw' }])).toBeUndefined()
})

it('groups consecutive RAW attempts and rejects a later return to an earlier TTL', () => {
  const rows = [
    { number: 2, text: '2|*||||||' },
    { number: 3, text: '2|*||||||' },
  ]
  expect(parseNextText(rows, 'nexttrace-raw').hops).toEqual([
    { ttl: 2, probes: [{ status: 'timeout' }, { status: 'timeout' }] },
  ])
  expect(() =>
    parseNextText([...rows, { number: 4, text: '1|*||||||' }], 'nexttrace-raw'),
  ).toThrowError(expect.objectContaining({ code: 'multiple-measurements', line: 4 }))
})

it('rejects a nonnumeric RTT in a RAW reply', () => {
  expect(() =>
    parseNextText([{ number: 6, text: '1|192.0.2.1||bad|64512||||||0|0' }], 'nexttrace-raw'),
  ).toThrowError(expect.objectContaining({ code: 'invalid-input', line: 6 }))
})

it('locates a malformed timing on the line following a grouped responder', () => {
  expect(() =>
    parseNextText(
      [
        { number: 9, text: '1 192.0.2.2 AS64512 location' },
        { number: 10, text: '    malformed timing' },
      ],
      'nexttrace',
    ),
  ).toThrowError(expect.objectContaining({ code: 'invalid-input', line: 10 }))
})

it('reports the title that starts a second fast-trace section', () => {
  expect(() =>
    parseNextText(
      [
        { number: 1, text: '『 广州移动 』' },
        { number: 2, text: '1   *' },
        { number: 3, text: '『 上海联通 』' },
      ],
      'nexttrace',
    ),
  ).toThrowError(expect.objectContaining({ code: 'multiple-measurements', line: 3 }))
})
