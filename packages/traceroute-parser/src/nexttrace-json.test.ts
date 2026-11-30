import { expect, it } from 'vitest'
import { parse } from './index'

// NTrace-core trace.Result, trace.Hop, net.IPAddr and time.Duration.
it('converts Go nanoseconds and skips empty TTL buckets without changing hop numbers', () => {
  const input = {
    Hops: [
      [],
      [
        {
          TTL: 2,
          Success: true,
          Address: { IP: 'fe80::1', Zone: 'en0' },
          RTT: 1234567,
          Hostname: '',
          Geo: { asnumber: 'AS64512/AS64513', country_en: 'Example', lat: 0, lng: 10 },
          MPLS: ['[MPLS: Lbl 99, TC 0, S 1, TTL 62]'],
        },
        { TTL: 2, Success: false, Address: null, RTT: 0 },
      ],
    ],
    TraceMapUrl: 'https://example.test/map',
    StopReason: {
      reason: 'max_hops',
      hop: 2,
      markers: ['!H'],
      responses: ['ICMP Host Unreachable'],
    },
  }
  expect(parse(input)).toEqual({
    format: 'nexttrace-json',
    mapUrl: input.TraceMapUrl,
    termination: {
      reason: 'max_hops',
      ttl: 2,
      markers: ['!H'],
      responses: ['ICMP Host Unreachable'],
    },
    hops: [
      {
        ttl: 2,
        probes: [
          {
            status: 'reply',
            rttMs: 1.234567,
            responder: {
              ip: 'fe80::1%en0',
              asns: [64512, 64513],
              geo: { countryEn: 'Example', latitude: 0, longitude: 10 },
            },
            mpls: [{ label: 99, trafficClass: 0, bottomOfStack: true, ttl: 62 }],
          },
          { status: 'timeout' },
        ],
      },
    ],
  })
})
