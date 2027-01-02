// "Check my trip": every lift at the stations a rider uses, for the way there and the way back.
//
// It does not plan a route. The lift map cannot always tell which platform a lift serves in a big
// station, and a wrong step-free route can strand someone. So the rider names the stations, we list
// every lift there that is or will be out, and the rider says which ones they do not use.
import type { LiftRow, LiveFile, LiveOutage, OddsFile } from './data'
import { STALE_AFTER_MIN } from './decide'
import type { Row } from './model'
import { type Band, type PlanView, buildPlan } from './verdict'

export const MAX_STOPS = 4
export const GO_CHOICES = [0, 60, 180, 360, 1440]
export const STAY_CHOICES = [120, 240, 480]
/** A lift is needed for a while, not for one instant: planned work starting within this counts. */
const NEED_FOR_MIN = 60

export interface Trip {
  /** Station complexes, in travel order. */
  stops: string[]
  goInMin: number
  /** Minutes between going and coming back. null = not coming back this way. */
  stayMin: number | null
  /** Lifts the rider said they do not use. */
  skip: string[]
}

export const EMPTY_TRIP: Trip = { stops: [], goInMin: 0, stayMin: null, skip: [] }

/** The whole trip lives in the link, so it can be shared and nothing is sent to us. */
export function tripPath(t: Trip): string {
  if (!t.stops.length) return '/trip'
  return `/trip/${t.stops.join(',')}/${t.goInMin}-${t.stayMin ?? 0}/${t.skip.join(',')}`.replace(/\/$/, '')
}

export function parseTrip(stops = '', times = '', skip = ''): Trip {
  const [go, stay] = times.split('-').map(Number)
  const list = (s: string) => [...new Set(s.split(',').filter(Boolean))]
  return {
    stops: list(stops).slice(0, MAX_STOPS),
    goInMin: GO_CHOICES.includes(go) ? go : 0,
    stayMin: STAY_CHOICES.includes(stay) ? stay : null,
    skip: list(skip),
  }
}

export interface Leg {
  way: 'there' | 'back'
  at: Date
  band: Band | null // null = out now, but too little history for odds
  plan: PlanView | null
  /** Set when planned work is booked for this time. */
  booked: LiveOutage | null
}

export interface Trouble {
  lift: LiftRow
  outage: LiveOutage | null
  legs: Leg[]
  skipped: boolean
}

export interface TripView {
  stale: boolean
  troubles: Trouble[]
  /** The worst answer among the lifts the rider uses. 'clear' = none reported out. */
  overall: Band | 'unknown' | 'clear'
}

const RANK = { unlikely: 0, unknown: 1, maybe: 2, rely: 3, clear: 4 }

const time = (s: string | null, missing: number) => (s ? new Date(s).getTime() : missing)

/** The booked work, if any, that closes a lift for someone who needs it at this time. */
export const bookedAt = (booked: LiveOutage[], at: Date): LiveOutage | null =>
  booked.find((b) => time(b.since, -Infinity) <= at.getTime() + NEED_FOR_MIN * 60000 && time(b.promised, Infinity) > at.getTime()) ?? null

export function checkTrip(x: {
  trip: Trip
  lifts: LiftRow[]
  live: LiveFile | null
  odds: OddsFile | null
  baseline: Row[] | null
  now: Date
}): TripView {
  const { trip, live, odds, baseline, now } = x
  const checkedAt = live ? new Date(live.checked_at) : null
  const ageMin = checkedAt ? (now.getTime() - checkedAt.getTime()) / 60000 : Infinity
  if (!live || !(ageMin <= STALE_AFTER_MIN)) return { stale: true, troubles: [], overall: 'unknown' }

  const times: { way: Leg['way']; min: number }[] = [{ way: 'there', min: trip.goInMin }]
  if (trip.stayMin !== null) times.push({ way: 'back', min: trip.goInMin + trip.stayMin })

  const troubles: Trouble[] = []
  for (const stop of trip.stops) {
    for (const lift of x.lifts.filter((l) => l.c === stop)) {
      const outage = live.out_now.find((o) => o.lift === lift.id) ?? null
      const booked = live.planned.filter((o) => o.lift === lift.id)
      const legs = times.map(({ way, min }): Leg => {
        const at = new Date(now.getTime() + min * 60000)
        const hit = bookedAt(booked, at)
        if (hit) return { way, at, band: 'unlikely', plan: null, booked: hit }
        if (!outage) return { way, at, band: 'rely', plan: null, booked: null }
        // Needed now and out now: no odds are needed to say it is out.
        const plan = buildPlan({ outage, odds, baseline, now, checkedAt, needInMin: min })
        return { way, at, band: min === 0 ? 'unlikely' : plan.band, plan, booked: null }
      })
      if (outage || legs.some((l) => l.booked)) troubles.push({ lift, outage, legs, skipped: trip.skip.includes(lift.id) })
    }
  }
  const words = troubles.filter((t) => !t.skipped).flatMap((t) => t.legs.map((l) => l.band ?? ('unknown' as const)))
  const overall = words.reduce<TripView['overall']>((worst, w) => (RANK[w] < RANK[worst] ? w : worst), 'clear')
  return { stale: false, troubles, overall }
}

export interface Booked {
  from: Date
  until: Date | null
  lifts: LiftRow[]
}

/** Work the MTA has already booked at these stations, soonest first. Lifts closed at the same time
 *  in the same station are one entry. */
export function bookedAhead(stops: string[], lifts: LiftRow[], live: LiveFile | null, now: Date): Booked[] {
  const mine = new Map(lifts.filter((l) => stops.includes(l.c)).map((l) => [l.id, l]))
  const groups = new Map<string, Booked>()
  for (const o of live?.planned ?? []) {
    const lift = mine.get(o.lift)
    if (!lift || !o.since || new Date(o.since) <= now) continue
    const key = `${lift.c}|${o.since}|${o.promised}`
    const g = groups.get(key) ?? { from: new Date(o.since), until: o.promised ? new Date(o.promised) : null, lifts: [] }
    if (!g.lifts.includes(lift)) g.lifts.push(lift)
    groups.set(key, g)
  }
  return [...groups.values()].sort((a, b) => a.from.getTime() - b.from.getTime())
}

/** Breakdowns in the last 12 months across these lifts, for lifts the MTA reports on. */
export function breakdowns(lifts: LiftRow[]): { lifts: number; total: number; worst: LiftRow | null } {
  const known = lifts.filter((l) => l.h && !l.x)
  return {
    lifts: known.length,
    total: known.reduce((n, l) => n + l.h![0], 0),
    worst: known.reduce<LiftRow | null>((w, l) => (l.h![0] > (w?.h?.[0] ?? 0) ? l : w), null),
  }
}
