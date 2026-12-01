import { expect, it } from 'vitest'
import { parseWindows } from './windows'

it('distinguishes a sub-millisecond bound from an exact 1 ms reply', () => {
  const { hops } = parseWindows([{ number: 2, text: '1 <1 ms * 1 ms 192.0.2.1' }])
  const responder = { ip: '192.0.2.1' }
  expect(hops[0].probes).toEqual([
    { status: 'reply', responder, rttMs: 1, rttLessThan: true },
    { status: 'timeout' },
    { status: 'reply', responder, rttMs: 1 },
  ])
})

it('keeps the unreachable response after a timeout, without assigning it an RTT', () => {
  const { hops } = parseWindows([
    { number: 4, text: '17 * gw [192.0.2.2] reports: Destination host unreachable.' },
  ])
  expect(hops[0].probes).toEqual([
    { status: 'timeout' },
    {
      status: 'reply',
      responder: { ip: '192.0.2.2', hostname: 'gw' },
      annotation: 'Destination host unreachable.',
    },
  ])
})

it('rejects a printed RTT that overflows a finite number', () => {
  const text = `1 ${'9'.repeat(400)} ms 192.0.2.1`
  expect(() => parseWindows([{ number: 3, text }])).toThrowError(
    expect.objectContaining({ code: 'invalid-input', line: 3 }),
  )
})
