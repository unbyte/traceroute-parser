import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { detect, parse, type TraceFormat } from '../src'

interface Fixture {
  filename: string
  input: string
  explicitFormat?: TraceFormat
}

const fixtures = join(import.meta.dirname, 'fixtures')

for (const entry of readdirSync(fixtures, { withFileTypes: true })) {
  if (!entry.isDirectory() || entry.name === 'rejected') continue
  const format = entry.name
  describe(format, () => {
    const directory = join(fixtures, format)
    const cases: Fixture[] = readdirSync(directory)
      .sort()
      .map((filename) => ({ filename, input: readFileSync(join(directory, filename), 'utf8') }))
    if (format === 'traceroute') {
      cases.push({
        filename: 'headerless.txt',
        input: readFileSync(join(fixtures, 'headerless.txt'), 'utf8'),
        explicitFormat: format,
      })
    }

    it.each(cases)('$filename', ({ filename, input, explicitFormat }) => {
      expect(detect(input)).toBe(explicitFormat ? undefined : format)
      const trace = parse(input, { format: explicitFormat })
      expect(trace.format).toBe(format)

      if (filename.endsWith('.json')) {
        const decoded: unknown = JSON.parse(input)
        expect(detect(decoded)).toBe(format)
        expect(parse(decoded)).toStrictEqual(trace)
      }
    })

    it('matches the parsed captures', async () => {
      const traces = Object.fromEntries(
        cases.map(({ filename, input, explicitFormat }) => [
          filename,
          parse(input, { format: explicitFormat }),
        ]),
      )
      await expect(traces).toMatchFileSnapshot(`./__snapshots__/${format}.snap`)
    })
  })
}

it('preserves the probe origin when given an individual Globalping result item', () => {
  const envelope = JSON.parse(
    readFileSync(join(fixtures, 'globalping-traceroute/envelope.json'), 'utf8'),
  )
  const trace = parse(envelope)
  const item = parse(envelope.results[0])
  const result = parse(envelope.results[0].result)
  expect(item.source).toEqual(trace.source)
  expect(item.hops).toEqual(trace.hops)
  expect(result.hops).toEqual(trace.hops)
  expect(result.source).toBeUndefined()
  expect(result.target).toBeUndefined()
})

it('accepts a finished Globalping result containing only its MTR table', () => {
  const rawOutput = readFileSync(join(fixtures, 'globalping-mtr/waiting-for-reply.txt'), 'utf8')
  expect(parse({ status: 'finished', rawOutput })).toStrictEqual(parse(rawOutput))
})

it.each([
  { filename: 'carrier-summary.txt', code: 'unknown-format', line: undefined },
  { filename: 'mixed-benchmark.txt', code: 'invalid-input', line: 3 },
  { filename: 'two-fast-trace-sections.txt', code: 'multiple-measurements', line: 5 },
])('rejects $filename', ({ filename, code, line }) => {
  const input = readFileSync(join(fixtures, 'rejected', filename), 'utf8')
  expect(() => parse(input)).toThrowError(expect.objectContaining({ code, line }))
})
