// Join the live outage, the past outages and the rider's question into one answer.
import { MAX_WAIT_MIN, STALE_AFTER_MIN, answer, sentence, type Answer, type Block, type Evidence } from './decide'
import type { LiveOutage, OddsFile } from './data'
import { MIN_SIMILAR, PLANNED_REASONS, odds as oddsFrom, pickSource, type Odds, type Row, type Source } from './model'

/** Only tell a rider to rely on a lift at 90% or more. On 2018 outages the model had never seen,
 *  that was right 96% of the time (see the scorecard). */
export const RELY_AT = 0.9

export interface Ask {
  outage: LiveOutage
  odds: OddsFile | null // our own recording so far
  baseline: Row[] | null // the 2018 recording
  now: Date
}

export interface Look {
  odds: Odds | null
  note: string | null // why there are no odds
  source: Source
  elapsedMin: number
  promised: Date | null
  planned: boolean
  /** When the chance it is back reaches 50% and 90%. */
  half: Date | null
  most: Date | null
}

const later = (from: Date, min: number | null) => (min === null ? null : new Date(from.getTime() + min * 60000))

/** What past outages say about this one. */
export function look(x: Ask): Look {
  const since = x.outage.since ? new Date(x.outage.since) : null
  const promised = x.outage.promised ? new Date(x.outage.promised) : null
  const elapsedMin = since ? Math.max(0, (x.now.getTime() - since.getTime()) / 60000) : 0
  const promisedMin = since && promised ? (promised.getTime() - since.getTime()) / 60000 : null
  const planned = PLANNED_REASONS.has(x.outage.reason)
  const own = x.odds?.rows ?? []
  const picked = x.baseline?.length ? pickSource(own, x.baseline, x.outage.reason, elapsedMin) : { source: 'recording' as const, rows: own }
  const odds = planned ? null : oddsFrom(picked.rows, x.outage.reason, promisedMin, elapsedMin)
  return {
    odds,
    note: odds ? null : `Fewer than ${MIN_SIMILAR} similar lifts were ever out this long, so we give no odds. Showing the MTA promise only.`,
    source: picked.source,
    elapsedMin,
    promised,
    planned,
    half: later(x.now, odds?.timeFor(0.5) ?? null),
    most: later(x.now, odds?.timeFor(RELY_AT) ?? null),
  }
}

// ---------- "I need it now": wait or go ----------

export interface VerdictView extends Answer {
  head: string | null
  body: string | null
  look: Look
}

export function buildVerdict(x: Ask & { checkedAt: Date | null; rerouteMin: number | null; noOtherRoute?: boolean }): VerdictView {
  const l = look(x)
  const curve = l.odds ? Array.from({ length: MAX_WAIT_MIN + 1 }, (_, m) => 1 - l.odds!.chance(m)) : null
  const a = answer({
    checkedAt: x.checkedAt,
    now: x.now,
    curve,
    oddsNote: l.note,
    rerouteMin: x.rerouteMin,
    noOtherRoute: x.noOtherRoute,
    plannedWork: l.planned
      ? { until: x.outage.promised, hoursLeft: l.promised ? (l.promised.getTime() - x.now.getTime()) / 3600000 : null }
      : null,
  })
  let head: string | null = null
  let body: string | null = null
  if (a.decision && l.odds && x.rerouteMin !== null) {
    const ev: Evidence = { n: l.odds.n, backWithinWait: l.odds.back(a.decision.wait), backWithinReroute: l.odds.back(x.rerouteMin) }
    ;({ head, body } = sentence(a.decision, x.rerouteMin, ev, x.now))
  } else if (a.decision && a.block?.kind === 'planned_work') {
    head = 'GO'
    body = 'This is planned work, scheduled to last hours. Take the other way.'
  }
  return { ...a, head, body, look: l }
}

// ---------- "I need it later": can I rely on it? ----------

export type Band = 'rely' | 'maybe' | 'unlikely'

export interface PlanView {
  block: Block | null
  band: Band | null
  at: Date
  chance: number | null
  back: number
  /** Does the sign say it will be back by then? null when the sign gives no time. */
  signSaysBack: boolean | null
  look: Look
}

/** The answer for one moment, from a look already taken. The map, the lift page and the trip check
 *  all use this, so they cannot disagree. null = too few similar outages to say. */
export function bandAt(l: Look, now: Date, at: Date): { band: Band | null; chance: number | null; signSaysBack: boolean | null } {
  const signSaysBack = l.promised ? l.promised.getTime() <= at.getTime() : null
  // Planned work follows its schedule, and schedules slip, so never "rely on it".
  if (l.planned) return { band: signSaysBack ? 'maybe' : 'unlikely', chance: null, signSaysBack }
  if (!l.odds) return { band: null, chance: null, signSaysBack }
  const chance = l.odds.chance((at.getTime() - now.getTime()) / 60000)
  return { band: chance >= RELY_AT ? 'rely' : chance >= 0.5 ? 'maybe' : 'unlikely', chance, signSaysBack }
}

export function buildPlan(x: Ask & { checkedAt: Date | null; needInMin: number }): PlanView {
  const l = look(x)
  const at = new Date(x.now.getTime() + x.needInMin * 60000)
  const { band, chance, signSaysBack } = bandAt(l, x.now, at)
  const base = { at, chance: null, back: 0, signSaysBack, look: l }
  const ageMin = x.checkedAt ? (x.now.getTime() - x.checkedAt.getTime()) / 60000 : Infinity
  if (!(ageMin <= STALE_AFTER_MIN)) return { ...base, block: { kind: 'stale', ageMin }, band: null }
  if (l.planned) return { ...base, block: { kind: 'planned_work', until: x.outage.promised }, band }
  if (!l.odds) return { ...base, block: { kind: 'too_little_data', note: l.note ?? '' }, band: null }
  return { ...base, block: null, chance, back: l.odds.back(x.needInMin), band }
}
