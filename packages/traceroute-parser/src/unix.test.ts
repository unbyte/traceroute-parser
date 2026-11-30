import { expect, it } from 'vitest'
import { parse } from './index'
import type { Trace } from './types'

// Synthetic capture following traceroute 2.1.6 print_probe and extension.c (-A -e).
it('changes responders within a TTL and carries Linux extensions across omitted addresses', () => {
  const input = [
    'traceroute to dest.example (192.0.2.1), 30 hops max, 60 byte packets',
    ' 4  gw (10.0.0.1) [AS64512] <MPLS:L=16,E=0,S=1,T=61>  0.000 ms !H  *  0.015 ms',
    '    alternate (192.0.2.3) [AS64513]  2.000 ms !<13>',
    ' 9  * *',
  ].join('\n')
  const a = { hostname: 'gw', ip: '10.0.0.1', asns: [64512] }
  const mpls = [{ label: 16, trafficClass: 0, bottomOfStack: true, ttl: 61 }]
  const expected: Trace = {
    format: 'traceroute',
    target: 'dest.example',
    destination: { hostname: 'dest.example', ip: '192.0.2.1' },
    maxHops: 30,
    packetSize: 60,
    hops: [
      {
        ttl: 4,
        probes: [
          { status: 'reply', responder: a, rttMs: 0, annotation: '!H', mpls },
          { status: 'timeout' },
          { status: 'reply', responder: a, rttMs: 0.015, mpls },
          {
            status: 'reply',
            responder: { ip: '192.0.2.3', hostname: 'alternate', asns: [64513] },
            rttMs: 2,
            annotation: '!<13>',
          },
        ],
      },
      { ttl: 9, probes: [{ status: 'timeout' }, { status: 'timeout' }] },
    ],
  }
  expect(parse(input)).toEqual(expected)
})

// Apple network_cmds-741.100.2 traceroute6 and jc v1.26.3 FreeBSD 12 fixtures.
it('keeps the reported IPv6 source, scoped addresses, and BSD ASN prefix', () => {
  const trace = parse(
    'traceroute6 to host (2001:db8::2) from 2001:db8::1, 64 hops max, 12 byte packets\nSkipping 2 intermediate hops\n 3 [AS0] fe80::1%en0  1.23 ms',
  )
  expect(trace.source).toEqual({ ip: '2001:db8::1' })
  expect(trace.hops).toEqual([
    {
      ttl: 3,
      probes: [{ status: 'reply', responder: { ip: 'fe80::1%en0', asns: [0] }, rttMs: 1.23 }],
    },
  ])
})

it('keeps an interrupted final reply with its responder and reports the missing RTT', () => {
  const input =
    'traceroute to dst (192.0.2.9), 4 hops max, 60 byte packets\n 1 *\n 2 router (192.0.2.2) 0.25 ms 192.0.2.3'
  const trace = parse(input)
  expect(trace.hops[1]).toEqual({
    ttl: 2,
    probes: [
      { status: 'reply', responder: { hostname: 'router', ip: '192.0.2.2' }, rttMs: 0.25 },
      { status: 'reply', responder: { ip: '192.0.2.3' } },
    ],
  })
  expect(trace.diagnostics).toEqual([
    { line: 3, message: 'The last responder has no printed RTT.' },
  ])
})

it('preserves Apple ECN annotations and normalizes microsecond samples', () => {
  const { hops } = parse('4 edge (192.0.2.2) 125 µs (ecn=bleached) !H 0,500 ms', {
    format: 'traceroute',
  })
  expect(hops[0].probes).toEqual([
    {
      status: 'reply',
      responder: { hostname: 'edge', ip: '192.0.2.2' },
      rttMs: 0.125,
      annotation: '(ecn=bleached) !H',
    },
    { status: 'reply', responder: { hostname: 'edge', ip: '192.0.2.2' }, rttMs: 0.5 },
  ])
})
