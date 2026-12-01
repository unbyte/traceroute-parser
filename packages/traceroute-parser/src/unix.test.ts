import { expect, it } from 'vitest'
import { parseUnix } from './unix'

it('attaches a BSD ASN prefix to the scoped IPv6 responder after skipped hops', () => {
  const { hops } = parseUnix([
    { number: 2, text: 'Skipping 2 intermediate hops' },
    { number: 3, text: ' 3 [AS0] fe80::1%en0  1.23 ms' },
  ])
  expect(hops).toEqual([
    {
      ttl: 3,
      probes: [{ status: 'reply', responder: { ip: 'fe80::1%en0', asns: [0] }, rttMs: 1.23 }],
    },
  ])
})

it('keeps an interrupted final reply and identifies the line with its missing RTT', () => {
  const trace = parseUnix([{ number: 8, text: '2 192.0.2.2 0.25 ms 192.0.2.3' }])
  expect(trace.hops[0].probes).toEqual([
    { status: 'reply', responder: { ip: '192.0.2.2' }, rttMs: 0.25 },
    { status: 'reply', responder: { ip: '192.0.2.3' } },
  ])
  expect(trace.diagnostics).toEqual([
    { line: 8, message: 'The last responder has no printed RTT.' },
  ])
})

it('converts microseconds to milliseconds and attaches ECN and ICMP annotations to their reply', () => {
  const { hops } = parseUnix([{ number: 4, text: '4 192.0.2.2 125 µs (ecn=bleached) !H 0,500 ms' }])
  const responder = { ip: '192.0.2.2' }
  expect(hops[0].probes).toEqual([
    { status: 'reply', responder, rttMs: 0.125, annotation: '(ecn=bleached) !H' },
    { status: 'reply', responder, rttMs: 0.5 },
  ])
})

it.each(['1 192.0.2.1 [AS64512 1 ms', '1 192.0.2.1 hi', '1 ::::: 1 ms'])(
  'rejects the malformed hop %j and locates the error',
  (text) => {
    expect(() => parseUnix([{ number: 6, text }])).toThrowError(
      expect.objectContaining({ code: 'invalid-input', line: 6 }),
    )
  },
)

it('rejects a second measurement header after a hop', () => {
  expect(() =>
    parseUnix([
      { number: 3, text: '1 *' },
      { number: 4, text: 'traceroute to target (192.0.2.1), 30 hops max, 60 byte packets' },
    ]),
  ).toThrowError(expect.objectContaining({ code: 'multiple-measurements', line: 4 }))
})
