/** Identifies the input syntax. Unix implementations share the traceroute text format. */
export type TraceFormat = 'traceroute' | 'tracert'

/** One observed measurement. Optional fields are present only when reported by the source. */
export interface Trace {
  format: TraceFormat
  /** The target named in the command header or measurement request. */
  target?: string
  destination?: Endpoint
  /** The machine or probe that performed the measurement. */
  source?: Endpoint
  maxHops?: number
  /** Size in bytes as printed by the tool. */
  packetSize?: number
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
}

/** A reported TTL. Missing TTLs are left out of the route. */
export interface Hop {
  ttl: number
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
