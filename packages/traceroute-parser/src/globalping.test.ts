import { expect, it } from 'vitest'
import { globalpingFormat, parseGlobalping } from './globalping'

const gateway = {
  resolvedAddress: '192.0.2.1',
  resolvedHostname: 'gateway',
  timings: [{ rtt: 0 }],
}

it('keeps structured replies when the probe uses an unrecognized raw output layout', () => {
  const { hops } = parseGlobalping(
    {
      status: 'finished',
      hops: [gateway],
      rawOutput: 'unavailable',
    },
    'globalping-traceroute',
  )
  expect(hops[0].probes).toEqual([
    { status: 'reply', responder: { ip: '192.0.2.1', hostname: 'gateway' }, rttMs: 0 },
  ])
})

it('keeps reported MTR samples and ASNs alongside aggregate loss', () => {
  const { hops } = parseGlobalping(
    {
      status: 'finished',
      hops: [
        {
          ...gateway,
          asn: [64512, 64513],
          stats: { total: 3, rcv: 1, drop: 2, loss: 66.7, avg: 0, jMin: null },
        },
      ],
    },
    'globalping-mtr',
  )
  const responder = { ip: '192.0.2.1', hostname: 'gateway', asns: [64512, 64513] }
  expect(hops[0].responders).toEqual([responder])
  expect(hops[0].probes).toEqual([{ status: 'reply', responder, rttMs: 0 }])
  expect(hops[0].summary).toEqual({
    sent: 3,
    received: 1,
    dropped: 2,
    lossPercent: 66.7,
    avgRttMs: 0,
  })
})

it.each([
  { status: 'in-progress', resolvedAddress: '192.0.2.1', hops: [gateway] },
  { type: 'ping', results: [] },
  { status: 'finished', rawOutput: 'ping 192.0.2.1' },
  { status: 'finished', hops: [{ resolver: '192.0.2.1', timings: { total: 4 } }] },
])('leaves unfinished and unrelated probe results unrecognized (%j)', (input) => {
  expect(globalpingFormat(input)).toBeUndefined()
})

it.each([
  { ...gateway, resolvedAddress: null, resolvedHostname: null },
  { ...gateway, timings: [{ rtt: -1 }] },
])('rejects an invalid structured reply (%j)', (hop) => {
  expect(() =>
    parseGlobalping({ status: 'finished', hops: [hop] }, 'globalping-traceroute'),
  ).toThrowError(expect.objectContaining({ code: 'invalid-input' }))
})

it('rejects traceroute hops in an MTR measurement', () => {
  expect(() =>
    parseGlobalping({ status: 'finished', hops: [gateway] }, 'globalping-mtr'),
  ).toThrowError(expect.objectContaining({ code: 'invalid-input' }))
})

it.each([
  { results: [], code: 'invalid-input' },
  { results: [{}, {}], code: 'multiple-measurements' },
])('requires exactly one probe result in an envelope ($code)', ({ results, code }) => {
  expect(() =>
    parseGlobalping(
      {
        type: 'traceroute',
        status: 'finished',
        results,
      },
      'globalping-traceroute',
    ),
  ).toThrowError(expect.objectContaining({ code }))
})
