/** Identifies the input syntax. Unix implementations share the traceroute text format. */
export type TraceFormat =
  | 'traceroute'
  | 'tracert'
  | 'mtr-report'
  | 'mtr-json'
  | 'globalping-mtr'
  | 'globalping-traceroute'
  | 'nexttrace'
  | 'nexttrace-raw'
  | 'nexttrace-table'
  | 'nexttrace-json'

/** One observed measurement. Optional fields are present only when reported by the source. */
export interface Trace {
  format: TraceFormat
  /** The target named in the command header or measurement request. */
  target?: string
  /** Target description printed above a NextTrace fast-trace section. */
  targetLabel?: string
  destination?: Endpoint
  /** The machine or probe that performed the measurement. */
  source?: MeasurementSource
  protocol?: 'icmp' | 'tcp' | 'udp'
  /** Name of the GeoIP data source reported by the tool. */
  geoProvider?: string
  /** Map link emitted by the producer. */
  mapUrl?: string
  maxHops?: number
  /** Packet size in bytes, or the producer’s expression for a varying size. */
  packetSize?: number | string
  /** Probe payload size in bytes when the tool reports it separately. */
  payloadSize?: number
  /** Start time in the producer’s original time zone and notation. */
  measuredAt?: string
  /** Time the provider created the measurement request. */
  requestedAt?: string
  testCycles?: number
  bitPattern?: string
  typeOfService?: number
  /** The producer's explanation for stopping, including ordinary command completion. */
  termination?: {
    reason: string
    ttl?: number
    detail?: string
    responses?: string[]
    markers?: string[]
  }
  /** Recoverable omissions in an otherwise usable capture. Line numbers start at one. */
  diagnostics?: { line: number; message: string }[]
  hops: Hop[]
}

/** An address, name or network identity supplied by the measurement. */
export interface Endpoint {
  ip?: string
  hostname?: string
  organization?: string
  geo?: GeoLocation
  /** Displayed location and owner text when the output omits field boundaries. */
  description?: string
  whois?: string
  domain?: string
  isp?: string
  prefix?: string
  geoProvider?: string
  /** Numeric ASNs and any textual labels emitted by the data provider, in source order. */
  asns?: (number | string)[]
  mpls?: MplsLabel[]
}

/** Identity and optional configuration of the probe that collected the measurement. */
export interface MeasurementSource extends Endpoint {
  tags?: string[]
  resolvers?: string[]
}

/** A reported TTL. Missing TTLs are left out of the route. */
export interface Hop {
  ttl: number
  /** Paths listed by an aggregate report, including alternate responders. */
  responders?: Endpoint[]
  /** Statistics across the hop, including all of its reported paths. */
  summary?: HopStatistics
  /** An error or status message printed for the entire hop. */
  annotation?: string
  /** Individual attempts in display order. */
  probes?: Probe[]
  /** The tool marked this entire TTL unanswered without reporting the number of attempts. */
  unanswered?: true
}

/** A measured reply or an explicitly reported unanswered attempt. */
export type Probe =
  | { status: 'timeout' }
  | {
      status: 'reply'
      responder: Endpoint
      rttMs?: number
      /** The measured RTT was strictly below rttMs, as in Windows' “<1 ms”. */
      rttLessThan?: true
      /** The producer’s reply annotation, such as !H or a destination-unreachable message. */
      annotation?: string
      mpls?: MplsLabel[]
    }

/** One entry in an MPLS label stack, in the order printed by the tool. */
export interface MplsLabel {
  label: number
  trafficClass: number
  bottomOfStack: boolean
  ttl: number
}

/** Reported counters, loss in percent (0–100), and latency and jitter in milliseconds. */
export interface HopStatistics {
  sent?: number
  received?: number
  dropped?: number
  lossPercent?: number
  lastRttMs?: number
  minRttMs?: number
  avgRttMs?: number
  maxRttMs?: number
  stddevRttMs?: number
  geometricMeanRttMs?: number
  jitterMs?: number
  minJitterMs?: number
  avgJitterMs?: number
  maxJitterMs?: number
  interarrivalJitterMs?: number
}

/** Location supplied by the measurement provider. Coordinates are in degrees. */
export interface GeoLocation {
  continent?: string
  state?: string
  country?: string
  region?: string
  city?: string
  district?: string
  countryEn?: string
  regionEn?: string
  cityEn?: string
  latitude?: number
  longitude?: number
}
