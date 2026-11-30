import { expect, it } from 'vitest'
import { detect, parse } from './index'

// Synthetic API v1 measurement, based on jsdelivr/globalping 81edcb9 components/schemas.yaml.
const result = {
  status: 'finished',
  resolvedAddress: '192.0.2.9',
  resolvedHostname: 'ptr.example',
  rawOutput:
    'traceroute to target.example (192.0.2.9), 20 hops max, 60 byte packets\n 1 * 192.0.2.1 0 ms 192.0.2.2 1 ms\n 2 * *',
  hops: [
    {
      resolvedAddress: '192.0.2.1',
      resolvedHostname: 'gateway',
      timings: [{ rtt: 0 }, { rtt: 1 }],
    },
    { resolvedAddress: null, resolvedHostname: null, timings: [] },
  ],
}
const item = {
  probe: {
    asn: 64512,
    network: 'Test ISP',
    tags: ['eyeball-network'],
    resolvers: ['192.0.2.53'],
    city: 'Shanghai',
    state: null,
    country: 'CN',
    continent: 'AS',
    latitude: 0,
    longitude: 12,
  },
  result,
}
const envelope = {
  status: 'finished',
  type: 'traceroute',
  target: 'target.example',
  createdAt: '2025-02-01T00:00:00Z',
  measurementOptions: { protocol: 'UDP' },
  results: [item],
}

it('parses one finished probe item, its bare result, or its one-result envelope', () => {
  const trace = parse(envelope)
  expect(trace).toMatchObject({
    format: 'globalping-traceroute',
    target: 'target.example',
    destination: { ip: '192.0.2.9', hostname: 'ptr.example' },
    source: {
      asns: [64512],
      organization: 'Test ISP',
      tags: ['eyeball-network'],
      resolvers: ['192.0.2.53'],
      geo: { city: 'Shanghai', country: 'CN', continent: 'AS', latitude: 0, longitude: 12 },
    },
    protocol: 'udp',
    requestedAt: envelope.createdAt,
    maxHops: 20,
    packetSize: 60,
  })
  expect(parse(item).source).toEqual(trace.source)
  expect(parse(result).source).toBeUndefined()
  expect(parse(result).target).toBeUndefined()
  expect(trace.hops).toEqual([
    {
      ttl: 1,
      probes: [
        { status: 'timeout' },
        { status: 'reply', rttMs: 0, responder: { ip: '192.0.2.1', hostname: 'gateway' } },
        { status: 'reply', rttMs: 1, responder: { ip: '192.0.2.2' } },
      ],
    },
    { ttl: 2, probes: [{ status: 'timeout' }, { status: 'timeout' }] },
  ])
})

it('uses structured replies when presentation output is absent or has a different layout', () => {
  expect(parse({ ...result, rawOutput: 'unavailable' }).hops).toEqual([
    {
      ttl: 1,
      probes: [0, 1].map((rttMs) => ({
        status: 'reply',
        responder: { ip: '192.0.2.1', hostname: 'gateway' },
        rttMs,
      })),
    },
    { ttl: 2, probes: [] },
  ])
})

// globalping-probe eae4c66 test/mocks/mtr-success-raw.json, anonymized and shortened.
it('retains both timings and MTR summaries including zero loss and missing latency', () => {
  const report = {
    ...result,
    rawOutput: '',
    hops: [
      {
        resolvedAddress: '192.0.2.1',
        resolvedHostname: '192.0.2.1',
        timings: [{ rtt: 0 }],
        asn: [64512, 64513],
        stats: { total: 3, rcv: 1, drop: 2, loss: 66.7, avg: 0, stDev: 0, jMin: 0 },
      },
      {
        resolvedAddress: null,
        resolvedHostname: null,
        timings: [],
        asn: [],
        stats: { total: 3, rcv: 0, drop: 3, loss: 100, avg: null },
      },
    ],
  }
  expect(detect(report)).toBe('globalping-mtr')
  const responder = { ip: '192.0.2.1', asns: [64512, 64513] }
  expect(parse(JSON.stringify(report)).hops).toEqual([
    {
      ttl: 1,
      responders: [responder],
      summary: {
        sent: 3,
        received: 1,
        dropped: 2,
        lossPercent: 66.7,
        avgRttMs: 0,
        stddevRttMs: 0,
        minJitterMs: 0,
      },
      probes: [{ status: 'reply', responder, rttMs: 0 }],
    },
    { ttl: 2, summary: { sent: 3, received: 0, dropped: 3, lossPercent: 100 }, probes: [] },
  ])
})

it('reads the raw-only MTR presentation, including rows with no statistics', () => {
  const rawOutput =
    'Host                            Loss% Drop Rcv Avg StDev Javg\n1. AS64512 64513 edge (192.0.2.1) 0.0% 0 3 0.1 0.2 0.3\n2. AS??? (waiting for reply)'
  const raw = parse(rawOutput)
  expect(raw.format).toBe('globalping-mtr')
  expect(parse({ status: 'finished', rawOutput }).hops).toEqual(raw.hops)
  expect(raw.hops).toEqual([
    {
      ttl: 1,
      responders: [{ ip: '192.0.2.1', hostname: 'edge', asns: [64512, 64513] }],
      summary: {
        lossPercent: 0,
        dropped: 0,
        received: 3,
        avgRttMs: 0.1,
        stddevRttMs: 0.2,
        avgJitterMs: 0.3,
      },
    },
    { ttl: 2, annotation: 'waiting for reply' },
  ])
})

it('rejects multiple probe results and identifies how to supply one', () => {
  expect(() => parse({ ...envelope, results: [item, item] })).toThrowError(
    expect.objectContaining({ code: 'multiple-measurements' }),
  )
})

it.each([
  { ...envelope, type: 'ping' },
  { ...envelope, results: [] },
  { ...result, status: 'in-progress' },
  { ...result, hops: [{ resolvedAddress: null, resolvedHostname: null, timings: [{ rtt: 3 }] }] },
  {
    ...result,
    hops: [{ resolvedAddress: '192.0.2.1', resolvedHostname: null, timings: [{ rtt: -1 }] }],
  },
  { status: 'finished', hops: [{ resolver: '192.0.2.1', timings: { total: 4 } }], rawOutput: '' },
  { ...envelope, type: 'mtr' },
  { status: 'finished', rawOutput: 'ping 192.0.2.1' },
])('rejects malformed, unfinished and unrelated measurements (%#)', (input) =>
  expect(() => parse(input)).toThrow(),
)

// The two fields differ in globalping-probe/test/mocks/trace-success-linux.json.
it('retains an IP-shaped resolved hostname distinct from the resolved address', () => {
  expect(parse({ ...result, resolvedHostname: '192.0.2.11' }).destination).toEqual({
    ip: '192.0.2.9',
    hostname: '192.0.2.11',
  })
})
