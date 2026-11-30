import { expect, it } from 'vitest'
import { detect, parse } from './index'

// NTrace-core printer/easy.go, v1.1.6, v1.3.9 and 318adfc. Values are synthetic.
it('groups consecutive RAW attempts and keeps labeled geographic fields', () => {
  const rows = [
    'NextTrace v1.3.9 2025-01-01',
    'IP Geo Data Provider: LeoMoeAPI',
    'traceroute to 192.0.2.8 (target.example), 30 hops max, 52 bytes payload, ICMP mode',
    '3|192.0.2.2|gw.example|1.23|64512|中国|广东省|广州|天河|Example Network|23.1|113.2',
    '3|*||||||',
    '7|*||||||',
  ]
  const trace = parse(rows.join('\n'))
  expect(detect(rows[3])).toBe('nexttrace-raw')
  expect(trace).toEqual({
    format: 'nexttrace-raw',
    target: 'target.example',
    destination: { ip: '192.0.2.8', hostname: 'target.example' },
    maxHops: 30,
    payloadSize: 52,
    protocol: 'icmp',
    geoProvider: 'LeoMoeAPI',
    hops: [
      {
        ttl: 3,
        probes: [
          {
            status: 'reply',
            rttMs: 1.23,
            responder: {
              ip: '192.0.2.2',
              hostname: 'gw.example',
              asns: [64512],
              organization: 'Example Network',
              geo: {
                country: '中国',
                region: '广东省',
                city: '广州',
                district: '天河',
                latitude: 23.1,
                longitude: 113.2,
              },
            },
          },
          { status: 'timeout' },
        ],
      },
      { ttl: 7, probes: [{ status: 'timeout' }] },
    ],
  })
})

it('keeps grouped terminal timings, alternate responders and the displayed location text', () => {
  const input = [
    'NextTrace v1.7.6',
    '[NextTrace API] preferred API IP - 192.0.2.1',
    'IP Geo Data Provider: NextTrace-API',
    '10.0.0.1 -> 192.0.2.9 (example.test), 30 hops max, 52 byte packets, TCP mode',
    '1   192.0.2.2       \x1b[32mAS64512\x1b[0m   [EXAMPLE]  United States New York Example ISP',
    '    edge.example                    * ms / 1.00 ms',
    '    192.0.2.3       *        LAN Address',
    '                                    2.50 ms',
    '    [MPLS: Lbl 42, TC 1, S 1, TTL 61]',
    '3   *',
    'Trace Stopped: No Continuing Route Observed at Hop 3 (ICMP Host Unreachable (!H))',
    'MapTrace URL: https://example.test/map',
  ].join('\n')
  const trace = parse(input)
  expect(trace).toMatchObject({
    format: 'nexttrace',
    source: { ip: '10.0.0.1' },
    protocol: 'tcp',
    termination: { reason: 'No Continuing Route Observed', ttl: 3 },
    mapUrl: 'https://example.test/map',
  })
  expect(trace.hops).toEqual([
    {
      ttl: 1,
      probes: [
        { status: 'timeout' },
        {
          status: 'reply',
          rttMs: 1,
          responder: {
            ip: '192.0.2.2',
            hostname: 'edge.example',
            asns: [64512],
            whois: 'EXAMPLE',
            description: 'United States New York Example ISP',
          },
        },
        {
          status: 'reply',
          rttMs: 2.5,
          responder: {
            ip: '192.0.2.3',
            description: 'LAN Address',
            mpls: [{ label: 42, trafficClass: 1, bottomOfStack: true, ttl: 61 }],
          },
        },
      ],
    },
    { ttl: 3, unanswered: true },
  ])
})

it('reads classic continuation attempts from an older header without a protocol', () => {
  const trace = parse(
    'IP Geo Data Provider: IP.SB\ntraceroute to 192.0.2.1, 30 hops max, 32 byte packets\n1\tgw (192.0.2.2) 0.00ms AS64513, China, Guangdong, Example Network\n\t*\n\t192.0.2.3 1.00ms *, LAN Address',
  )
  expect(trace.hops[0].probes).toEqual([
    {
      status: 'reply',
      responder: {
        hostname: 'gw',
        ip: '192.0.2.2',
        asns: [64513],
        description: 'China, Guangdong, Example Network',
      },
      rttMs: 0,
    },
    { status: 'timeout' },
    { status: 'reply', responder: { ip: '192.0.2.3', description: 'LAN Address' }, rttMs: 1 },
  ])
})

it.each([
  { Hops: [[{ TTL: 1, Success: true, Address: null }]], TraceMapUrl: '' },
  { Hops: [[{ TTL: 1, Success: true, Address: { IP: 'router' }, RTT: 4 }]], TraceMapUrl: '' },
  {
    Hops: [
      [
        { TTL: 1, Success: false, Address: null },
        { TTL: 2, Success: false, Address: null },
      ],
    ],
    TraceMapUrl: '',
  },
  '2|*||||||\n1|*||||||',
  '1|192.0.2.1||bad|64512||||||0|0',
  'IP Geo Data Provider: IP.SB\ntraceroute to 192.0.2.1, 30 hops max, 32 byte packets\n1 192.0.2.2 AS64512 location\nmalformed timing',
])('rejects inconsistent text and JSON (%#)', (input) => expect(() => parse(input)).toThrow())

it('parses one titled fast-trace section and rejects concatenated destinations', () => {
  const section =
    '『 广州移动 』\ntraceroute to 192.0.2.1, 30 hops max, 52 byte packets, ICMP mode\n1   *'
  expect(parse(section)).toMatchObject({
    format: 'nexttrace',
    targetLabel: '广州移动',
    hops: [{ ttl: 1, unanswered: true }],
  })
  expect(() => parse([section, section].join('\n'))).toThrowError(
    expect.objectContaining({ code: 'multiple-measurements' }),
  )
})

// oneclickvirt/nt3 34bb950 suppresses repeated stars and omits TTLs in this ECS rendering.
it('rejects a VPS summary whose original hop numbers cannot be recovered', () => {
  const input =
    '广州移动 - ICMP v4 -traceroute to 192.0.2.1, 30 hops max, 52 byte packets\n*\n1.20 ms     AS64512    [EXAMPLE]    广东 广州'
  expect(detect(input)).toBeUndefined()
  expect(() => parse(input)).toThrow()
})
