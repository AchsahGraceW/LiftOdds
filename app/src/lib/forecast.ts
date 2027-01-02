// The city forecast: for any moment in the next 24 hours, which stations have a lift that is out,
// may be back, or is probably back. It joins today's outages and their odds with booked work.
//
// It cannot know which working lift will break next, and the screen says so.
import type { LiftRow, LiveFile, LiveOutage, OddsFile } from './data'
import type { Row } from './model'
import { bookedAt } from './trip'
import { type Band, type Look, bandAt, look } from './verdict'

export type State = Band | 'unknown'
/** Worst first. A station is as good as its worst lift, because we cannot tell which one a rider needs. */
const WORST: State[] = ['unlikely', 'unknown', 'maybe', 'rely']

export interface LiftAt {
  lift: LiftRow
  state: State
  chance: number | null
  /** Set when booked work, not today's outage, closes the lift at this time. */
  booked: LiveOutage | null
  outage: LiveOutage | null
}

export interface StationAt {
  /** Station complex. */
  id: string
  name: string
  state: State
  lifts: LiftAt[]
}

interface Watched {
  lift: LiftRow
  outage: LiveOutage | null
  look: Look | null
  booked: LiveOutage[]
}

/** Work out each outage's odds once. Asking about another time is then cheap enough to drag through. */
export function watch(x: { lifts: LiftRow[]; live: LiveFile; odds: OddsFile | null; baseline: Row[] | null; now: Date }): Watched[] {
  return x.lifts.flatMap((lift) => {
    const outage = x.live.out_now.find((o) => o.lift === lift.id) ?? null
    const booked = x.live.planned.filter((o) => o.lift === lift.id)
    if (!outage && !booked.length) return []
    return [{ lift, outage, booked, look: outage && look({ outage, odds: x.odds, baseline: x.baseline, now: x.now }) }]
  })
}

/** Every station with a lift in doubt at this time, worst first. A station not listed has none reported. */
export function forecastAt(watched: Watched[], now: Date, at: Date): StationAt[] {
  const stations = new Map<string, StationAt>()
  for (const { lift, outage, look: l, booked } of watched) {
    const hit = bookedAt(booked, at)
    if (!outage && !hit) continue
    const { band, chance } = l ? bandAt(l, now, at) : { band: null, chance: null }
    // Out now and needed now: no odds are needed to say it is out.
    const state: State = hit || at <= now ? 'unlikely' : (band ?? 'unknown')
    const s = stations.get(lift.c) ?? { id: lift.c, name: lift.s, state, lifts: [] }
    if (WORST.indexOf(state) < WORST.indexOf(s.state)) s.state = state
    s.lifts.push({ lift, state, chance: hit ? null : chance, booked: hit, outage })
    stations.set(lift.c, s)
  }
  return [...stations.values()].sort((a, b) => WORST.indexOf(a.state) - WORST.indexOf(b.state) || a.name.localeCompare(b.name))
}

/** Now, then every half hour on the clock for 24 hours. */
export function steps(now: Date, everyMin = 30, hours = 24): Date[] {
  const size = everyMin * 60000
  const first = (Math.floor(now.getTime() / size) + 1) * size
  return [now, ...Array.from({ length: (hours * 60) / everyMin }, (_, i) => new Date(first + i * size))]
}

/** Lifts the sign said would be back by now, and are still out: the longest overdue first. */
export function overdue(live: LiveFile, now: Date): { outage: LiveOutage; lateMin: number }[] {
  return live.out_now
    .filter((o) => o.promised)
    .map((outage) => ({ outage, lateMin: (now.getTime() - new Date(outage.promised!).getTime()) / 60000 }))
    .filter((x) => x.lateMin >= 1)
    .sort((a, b) => b.lateMin - a.lateMin)
}

/** The lift that has been out the longest. */
export function longestOut(live: LiveFile): LiveOutage | null {
  return live.out_now.filter((o) => o.since).sort((a, b) => a.since!.localeCompare(b.since!))[0] ?? null
}
