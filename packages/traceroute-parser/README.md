# traceroute-parser

A pure JS library to parse traceroute and MTR output in browsers and Node.js.

```js
import { parse } from 'traceroute-parser'

const trace = parse(`traceroute to example.net (192.0.2.9), 30 hops max, 60 byte packets
 1  gateway (192.0.2.1)  0.42 ms  *
 2  192.0.2.9  1.20 ms`)

const [firstHop] = trace.hops
```

## Reading hops

`trace.hops` keeps the TTL printed for each hop. In the example, `firstHop.ttl` is `1`. Its `probes` array contains a reply from `192.0.2.1` with `rttMs: 0.42`, followed by `{ status: 'timeout' }`. Each reply carries its own responder, so two replies at the same TTL can have different addresses.

RTTs are in milliseconds. A Windows reply printed as `<1 ms` has `rttMs: 1` and `rttLessThan: true`. When grouped NextTrace output prints a single star for an entire hop, the hop has `unanswered: true` and the attempt count is unknown.

MTR reports collect packet counts, loss, latency, and jitter in `hop.summary`. Loss is a percentage from 0 to 100. `hop.responders` lists the reported paths. A Globalping MTR result can also include individual timings in `hop.probes`.

## Supported formats

`parse(input)` reads one measurement from terminal text, JSON text, or a decoded JSON object. To identify a format before parsing, call `detect(input)`. It returns a format name or `undefined` when it cannot recognize the input.

| Format                  | Input                                                                                                |
| ----------------------- | ---------------------------------------------------------------------------------------------------- |
| `traceroute`            | Linux, macOS, and BSD `traceroute` and `traceroute6`. Captures include macOS 10.14.6 and FreeBSD 12. |
| `tracert`               | Windows `tracert` with English or Simplified Chinese output.                                         |
| `nexttrace`             | NextTrace grouped and classic output, including a single fast-trace section.                         |
| `nexttrace-raw`         | Pipe-delimited NextTrace traceroute attempts as printed by v1.3.9.                                   |
| `nexttrace-table`       | NextTrace traceroute tables with the `Latency` or older `Lantency` heading.                          |
| `nexttrace-json`        | NextTrace traceroute JSON with probe attempts grouped under `Hops`.                                  |
| `mtr-report`            | MTR report and wide-report text, including reordered statistics columns.                             |
| `mtr-json`              | Native MTR JSON with `report.mtr` and `report.hubs`.                                                 |
| `globalping-traceroute` | A finished Globalping traceroute result.                                                             |
| `globalping-mtr`        | A finished Globalping MTR result or its raw MTR table.                                               |

For a Globalping measurement with several probes, use `measurement.results.map(item => parse(item))` to keep each probe's identity with its trace. You can also pass a one-result measurement or a bare `item.result`. The measurement envelope supplies the requested target and the probe item supplies the source.

## Parsing partial captures

When a capture starts at a hop and the format is ambiguous, pass its format explicitly. MTR text still needs its column header to identify the statistics.

```js
const trace = parse('8  gateway (192.0.2.1)  4 ms\n10  *', { format: 'traceroute' })
const ttls = trace.hops.map((hop) => hop.ttl)
```

Here `ttls` is `[8, 10]`. If a Unix capture ends after a responder's address but before its RTT, the reply retains its address and `trace.diagnostics` identifies the incomplete line.

Pass individual sections from benchmark reports. On failure, `parse` throws a `TraceParseError` with a `code` of `unknown-format`, `invalid-input`, `multiple-measurements`, or `input-too-large`. Its optional `line` counts from one. Text input is limited to 1,048,576 UTF-16 code units per measurement and 16,384 per terminal line.
