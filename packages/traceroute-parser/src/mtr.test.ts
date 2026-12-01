import { expect, it } from 'vitest'
import { parseMtrJson, parseMtrReport } from './mtr'

it('uses the selected column order and accepts decimal commas in report rows', () => {
  const { hops } = parseMtrReport([
    { number: 1, text: 'HOST: origin Avg Rcv Loss% Javg' },
    { number: 2, text: ' 4.|-- gateway 2,1 3 0,0% -' },
  ])
  expect(hops[0].summary).toEqual({ avgRttMs: 2.1, received: 3, lossPercent: 0 })
})

it.each(['1.|-- gateway 3', '1.|-- gateway 3 125%'])(
  'rejects an incomplete or out-of-range statistic in %j',
  (text) => {
    expect(() =>
      parseMtrReport([
        { number: 2, text: 'HOST: origin Snt Loss%' },
        { number: 7, text },
      ]),
    ).toThrowError(expect.objectContaining({ code: 'invalid-input', line: 7 }))
  },
)

it('reports the line where a second MTR report begins', () => {
  expect(() =>
    parseMtrReport([
      { number: 2, text: 'HOST: origin Snt' },
      { number: 3, text: '1.|-- ??? 3' },
      { number: 4, text: 'Start: 2025-03-02T12:35:00+0000' },
    ]),
  ).toThrowError(expect.objectContaining({ code: 'multiple-measurements', line: 4 }))
})

it.each([
  { host: '???', Snt: 3 },
  { count: 2, host: '???', Avg: '3ms' },
])('rejects a malformed JSON hub %j', (hub) => {
  expect(() => parseMtrJson({ report: { mtr: {}, hubs: [hub] } })).toThrowError(
    expect.objectContaining({ code: 'invalid-input' }),
  )
})
