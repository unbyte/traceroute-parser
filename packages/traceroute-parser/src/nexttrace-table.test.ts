import { expect, it } from 'vitest'
import { parse } from './index'

// Fixed-width text from the NextTrace --table layout. v1.3.9 printed "Lantency".
it.each(['Latency', 'Lantency'])(
  'preserves empty table cells and unnumbered attempts (%s)',
  (heading) => {
    const input = [
      'IP Geo Data Provider: IP.SB',
      'traceroute to 192.0.2.8, 30 hops max, 52 byte packets, ICMP mode',
      `\x1b[H\x1b[2JHop  IP                   ${heading.padEnd(10)}ASN    Location        Owner`,
      '4    gw (192.0.2.1)       1.00ms    64512  City, RG, CN    Example Transit',
      '     *',
      '9    192.0.2.9            0.00ms                           Example Network',
    ].join('\n')
    const trace = parse(input)
    expect(trace.format).toBe('nexttrace-table')
    expect(trace.hops).toEqual([
      {
        ttl: 4,
        probes: [
          {
            status: 'reply',
            rttMs: 1,
            responder: {
              ip: '192.0.2.1',
              hostname: 'gw',
              asns: [64512],
              geo: { city: 'City', region: 'RG', country: 'CN' },
              organization: 'Example Transit',
            },
          },
          { status: 'timeout' },
        ],
      },
      {
        ttl: 9,
        probes: [
          {
            status: 'reply',
            rttMs: 0,
            responder: { ip: '192.0.2.9', organization: 'Example Network' },
          },
        ],
      },
    ])
  },
)
