import { expect, it } from 'vitest'
import { coordinates, parseNextJson } from './nexttrace-json'

it('converts Go RTT nanoseconds and keeps a zero-duration reply distinct from a timeout', () => {
  const reply = { TTL: 5, Success: true, Address: { IP: '192.0.2.1' } }
  const { hops } = parseNextJson({
    Hops: [
      [],
      [
        { ...reply, RTT: 1_234_567 },
        { ...reply, RTT: 0 },
        { TTL: 5, Success: false, Address: null, RTT: 0 },
      ],
    ],
  })
  const responder = { ip: '192.0.2.1' }
  expect(hops).toEqual([
    {
      ttl: 5,
      probes: [
        { status: 'reply', responder, rttMs: 1.234567 },
        { status: 'reply', responder, rttMs: 0 },
        { status: 'timeout' },
      ],
    },
  ])
})

it.each([null, { IP: 'router' }])(
  'requires an IP address on successful replies with Address=%j',
  (Address) => {
    expect(() =>
      parseNextJson({ Hops: [[{ TTL: 1, Address, Success: true, RTT: 4 }]] }),
    ).toThrowError(expect.objectContaining({ code: 'invalid-input' }))
  },
)

it('rejects two TTLs in the same attempt group', () => {
  const timeout = { Success: false, Address: null }
  expect(() =>
    parseNextJson({
      Hops: [
        [
          { ...timeout, TTL: 1 },
          { ...timeout, TTL: 2 },
        ],
      ],
    }),
  ).toThrowError(expect.objectContaining({ code: 'invalid-input' }))
})

it('omits the zero coordinate pair and retains points on the equator', () => {
  const missing = {}
  coordinates(missing, 0, 0)
  expect(missing).toEqual({})

  const equator = {}
  coordinates(equator, 0, 10)
  expect(equator).toEqual({ latitude: 0, longitude: 10 })
})
