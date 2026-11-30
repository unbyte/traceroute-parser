/** Identifies the input syntax. Unix implementations share the traceroute text format. */
export type TraceFormat = 'traceroute' | 'tracert' | 'mtr-report' | 'mtr-json'

/** One observed measurement. Optional fields are present only when reported by the source. */
export interface Trace {
  format: TraceFormat
  /** The target named in the command header or measurement request. */
  target?: string
  destination?: Endpoint
  /** The machine or probe that performed the measurement. */
  source?: Endpoint
  maxHops?: number
  /** Packet size in bytes, or the producer’s expression for a varying size. */
  packetSize?: number | string
  /** Start time in the producer’s original time zone and notation. */
  measuredAt?: string
  testCycles?: number
  bitPattern?: string
  typeOfService?: number
  /** The producer's explanation for stopping, including ordinary command completion. */
  termination?: { reason: string }
  hops: Hop[]
}

/** An address, name or network identity supplied by the measurement. */
export interface Endpoint {
  ip?: string
  hostname?: string
  /** Numeric ASNs and any textual labels emitted by the data provider, in source order. */
  asns?: (number | string)[]
  mpls?: MplsLabel[]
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
      /** The producer's ICMP marker, e.g. !H. */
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
