import { expect, it } from 'vitest'
import { tableHops } from './nexttrace-table'

const header = {
  number: 1,
  text: 'Hop  IP                   Latency   ASN    Location        Owner',
}

it('keeps the owner in its column when ASN and location are blank', () => {
  const hops = tableHops([
    header,
    {
      number: 2,
      text: '4    192.0.2.1            0.00ms                           Example Network',
    },
  ])
  expect(hops[0].probes).toEqual([
    { status: 'reply', responder: { ip: '192.0.2.1', organization: 'Example Network' }, rttMs: 0 },
  ])
})

it('attaches an unnumbered timeout to the preceding TTL', () => {
  const hops = tableHops([header, { number: 2, text: '4    *' }, { number: 3, text: '     *' }])
  expect(hops).toEqual([{ ttl: 4, probes: [{ status: 'timeout' }, { status: 'timeout' }] }])
})

it('rejects an unnumbered row before the first TTL', () => {
  expect(() => tableHops([header, { number: 3, text: '     *' }])).toThrowError(
    expect.objectContaining({ code: 'invalid-input', line: 3 }),
  )
})
