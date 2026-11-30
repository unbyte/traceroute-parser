import { expect, it } from 'vitest'
import { parse } from './index'

// Synthetic Microsoft tracert /d and reverse-DNS rows with CRLF and a wrapped header.
it('preserves a sub-millisecond bound and a timeout between replies', () => {
  const trace = parse(
    [
      'Tracing route to target.example [2001:db8::9]',
      'over a maximum of 30 hops:',
      '',
      ' 1   <1 ms    *    5 ms   gateway [2001:db8::1]',
      ' 2     *      *      *    Request timed out.',
      'Trace complete.',
    ].join('\r\n'),
  )
  const responder = { hostname: 'gateway', ip: '2001:db8::1' }
  expect(trace).toEqual({
    format: 'tracert',
    target: 'target.example',
    destination: { hostname: 'target.example', ip: '2001:db8::9' },
    maxHops: 30,
    hops: [
      {
        ttl: 1,
        probes: [
          { status: 'reply', responder, rttMs: 1, rttLessThan: true },
          { status: 'timeout' },
          { status: 'reply', responder, rttMs: 5 },
        ],
      },
      { ttl: 2, probes: Array(3).fill({ status: 'timeout' }) },
    ],
    termination: { reason: 'Trace complete.' },
  })
})

it('recognizes Simplified Chinese tracert and numeric destinations', () => {
  const trace = parse(
    '通过最多 30 个跃点跟踪\n到 192.0.2.1 的路由:\n 1   *   *   *   请求超时。\n跟踪完成。',
  )
  expect(trace).toMatchObject({
    format: 'tracert',
    maxHops: 30,
    destination: { ip: '192.0.2.1' },
    hops: [{ ttl: 1, probes: Array(3).fill({ status: 'timeout' }) }],
  })
})

// Anonymized Windows capture shape from Microsoft Q&A 1655778 and 740651.
it('keeps an unreachable reply with no RTT and any preceding timeouts', () => {
  const trace = parse(
    'Tracing route to 192.0.2.9 over a maximum of 30 hops:\n 17 * gw [192.0.2.2] reports: Destination host unreachable.\nTrace complete.',
  )
  expect(trace.hops).toEqual([
    {
      ttl: 17,
      probes: [
        { status: 'timeout' },
        {
          status: 'reply',
          responder: { ip: '192.0.2.2', hostname: 'gw' },
          annotation: 'Destination host unreachable.',
        },
      ],
    },
  ])
})
