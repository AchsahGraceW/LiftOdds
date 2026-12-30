// Join the live outage, the odds and the rider's other-route time into one answer.
import { answer, curveFrom, decide, sentence, type Answer, type Evidence } from './decide'
import { type LiveOutage, type OddsFile, pickGroup, promiseBucket } from './data'

export interface VerdictInput {
  outage: LiveOutage
  odds: OddsFile | null
  checkedAt: Date | null
  now: Date
  rerouteMin: number | null
  noOtherRoute?: boolean
}

export interface VerdictView extends Answer {
  head: string | null
  body: string | null
  groupLabel: string | null
  widened: boolean
  n: number
  elapsedMin: number
  promised: Date | null
  usual: { backWithin60: number; n: number } | null
  oddsNote: string | null
}

export function buildVerdict(x: VerdictInput): VerdictView {
  const since = x.outage.since ? new Date(x.outage.since) : null
  const promised = x.outage.promised ? new Date(x.outage.promised) : null
  const elapsedMin = since ? Math.max(0, (x.now.getTime() - since.getTime()) / 60000) : 0
  const promisedHours = since && promised ? (promised.getTime() - since.getTime()) / 3600000 : null
  const hoursLeft = promised ? (promised.getTime() - x.now.getTime()) / 3600000 : null

  let curve: number[] | null = null
  let groupLabel: string | null = null
  let widened = false
  let n = 0
  let oddsNote: string | null = null
  if (!x.odds) {
    oddsNote = 'No odds file yet. Showing the MTA promise only.'
  } else {
    const picked = pickGroup(x.odds, x.outage.reason, promiseBucket(promisedHours))
    if (picked.group?.curve) {
      curve = curveFrom(picked.group.curve, elapsedMin)
      groupLabel = picked.group.label
      widened = picked.widened
      n = picked.group.n
      if (!curve) oddsNote = 'No similar outage in our recording lasted this long, so no odds. Showing the MTA promise only.'
    } else {
      oddsNote = `Fewer than ${x.odds.group_min} similar outages recorded so far, so no odds. Showing the MTA promise only.`
    }
  }

  const a = answer({
    checkedAt: x.checkedAt,
    now: x.now,
    curve,
    oddsNote,
    rerouteMin: x.rerouteMin,
    noOtherRoute: x.noOtherRoute,
    plannedWork: x.outage.reason === 'Planned Work' ? { until: x.outage.promised, hoursLeft } : null,
  })

  let head: string | null = null
  let body: string | null = null
  if (a.decision && curve && x.rerouteMin !== null) {
    const ev: Evidence = {
      n,
      backWithinWait: Math.round(n * (1 - (curve[a.decision.wait] ?? 1))),
      backWithinReroute: Math.round(n * (1 - (curve[Math.min(curve.length - 1, Math.round(x.rerouteMin))] ?? 1))),
    }
    ;({ head, body } = sentence(a.decision, x.rerouteMin, ev, x.now))
  } else if (a.decision && a.block?.kind === 'planned_work') {
    head = 'GO'
    body = 'This is planned work, scheduled to last hours. Take the other way.'
  }
  const usual = curve ? { backWithin60: Math.round(n * (1 - curve[60])), n } : null
  return { ...a, head, body, groupLabel, widened, n, elapsedMin, promised, usual, oddsNote }
}

export { decide }
