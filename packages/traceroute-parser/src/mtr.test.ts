import { expect, it } from 'vitest'
import { detect, parse } from './index'

// Synthetic mtr fdff686 report_close output with -w -b -z -o and -e.
it('reads selected MTR columns in header order and keeps alternate paths at their TTL', () => {
  const trace = parse(
    [
      'Start: 2025-03-02T12:34:56+0000',
      'HOST: origin.example                         Snt  Loss%  Javg  Rcv',
      ' 4. AS64512 gw.example (192.0.2.1)            10  0.0%    0.1   10',
      '        192.0.2.2',
      '        [MPLS: Lbl 100 TC 0 S 1 TTL 63]',
      ' 9. AS??? ???                                10  100%      -    0',
    ].join('\n'),
  )
  expect(trace).toEqual({
    format: 'mtr-report',
    measuredAt: '2025-03-02T12:34:56+0000',
    source: { hostname: 'origin.example' },
    hops: [
      {
        ttl: 4,
        responders: [
          { asns: [64512], hostname: 'gw.example', ip: '192.0.2.1' },
          {
            ip: '192.0.2.2',
            mpls: [{ label: 100, trafficClass: 0, bottomOfStack: true, ttl: 63 }],
          },
        ],
        summary: { sent: 10, lossPercent: 0, avgJitterMs: 0.1, received: 10 },
      },
      { ttl: 9, summary: { sent: 10, lossPercent: 100, received: 0 } },
    ],
  })
})

const report = {
  report: {
    mtr: { src: 'origin', dst: 'target', tests: 5, psize: '64', bitpattern: '0x00', tos: 0 },
    hubs: [
      { count: 3, host: '2001:db8::1', ASN: 'AS64512', 'Loss%': 0, Gmean: 1.5, Drop: 0 },
      { count: 5, host: '???', Snt: 5 },
    ],
  },
}

it('accepts native MTR JSON as text or an already-decoded report', () => {
  expect(detect(report)).toBe('mtr-json')
  const result = parse(JSON.stringify(report))
  expect(parse(report)).toEqual(result)
  expect(result).toEqual({
    format: 'mtr-json',
    source: { hostname: 'origin' },
    target: 'target',
    destination: { hostname: 'target' },
    packetSize: 64,
    testCycles: 5,
    bitPattern: '0x00',
    typeOfService: 0,
    hops: [
      {
        ttl: 3,
        responders: [{ ip: '2001:db8::1', asns: [64512] }],
        summary: { lossPercent: 0, geometricMeanRttMs: 1.5, dropped: 0 },
      },
      { ttl: 5, summary: { sent: 5 } },
    ],
  })
})

it.each([
  'HOST: origin Snt Loss%\n1.|-- gateway 3',
  'HOST: origin Snt Loss%\n1.|-- gateway 3 125%',
  'HOST: origin Snt\n1.|-- ??? 3\nStart: tomorrow\nHOST: other Snt\n1.|-- ??? 5',
  { report: { mtr: {}, hubs: [{}] } },
  { report: { mtr: {}, hubs: [{ count: 2, host: '???', Avg: '3ms' }] } },
])('rejects invalid and combined reports (%#)', (input) => {
  expect(() => parse(input)).toThrow()
})

it('accepts ordinary report mode and decimal commas', () => {
  expect(
    parse('HOST: x Loss% Snt Last Avg Best Wrst StDev\n 1.|-- gateway 0,0% 1 2,1 2,1 2,1 2,1 0')
      .hops[0],
  ).toEqual({
    ttl: 1,
    responders: [{ hostname: 'gateway' }],
    summary: {
      lossPercent: 0,
      sent: 1,
      lastRttMs: 2.1,
      avgRttMs: 2.1,
      minRttMs: 2.1,
      maxRttMs: 2.1,
      stddevRttMs: 0,
    },
  })
})
