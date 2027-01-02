// What we can say about lifts in other cities. The odds are worked out by jobs/world.py.
import type { CitiesFile, City, CityOutage, LiveFile } from './data'
import { PLANNED_REASONS } from './model'
import { RELY_AT, type Band } from './verdict'

/** The cities are checked every 15 minutes. After four missed checks we stop giving odds. */
export const CITY_STALE_MIN = 60

/** Who to call when someone is trapped. A number that does not work there is worse than none, so every city has its own. */
export const EMERGENCY: Record<string, string | undefined> = {
  boston: '911', philadelphia: '911', chicago: '911', toronto: '911', london: '999', france: '112', vienna: '112', cologne: '112',
}

/** What the operator tells riders about the return: a day or time, a rough period, or nothing. */
export type Told = 'time' | 'rough' | 'none'
export const toldWhen = (o: CityOutage): Told => (o.promised ? 'time' : o.about ? 'rough' : 'none')

export const isOld = (c: City, now: Date) => now.getTime() - new Date(c.checked_at).getTime() > CITY_STALE_MIN * 60_000

/** New York from its own minute-by-minute feed, in the same shape as the other cities. */
export function newYork(live: LiveFile, lifts: number): City {
  return {
    id: 'new-york', name: 'New York', country: 'United States', tz: 'America/New_York', checked_at: live.checked_at, ok: true, lifts, recorded: 0, basis: 'recording',
    outages: live.out_now.map((o) => ({
      lift: o.lift, station: o.station, where: o.serving, since: o.since ?? undefined, promised: o.promised ?? undefined, planned: PLANNED_REASONS.has(o.reason),
    })),
  }
}

/** Every city we can show, the most broken lifts first. */
export function everywhere(file: CitiesFile | null, live: LiveFile | null, lifts: number): City[] {
  return [...(live ? [newYork(live, lifts)] : []), ...(file?.cities ?? [])].sort((a, b) => b.outages.length - a.outages.length)
}

export function tally(cities: City[]) {
  const all = cities.flatMap((c) => c.outages.map(toldWhen))
  const n = (t: Told) => all.filter((x) => x === t).length
  return { out: all.length, time: n('time'), rough: n('rough'), none: n('none'), systems: cities.length, countries: new Set(cities.map((c) => c.country)).size }
}

const DAY_ONLY = /^\d{4}-\d\d-\d\d$/
const show = (d: Date, timeZone: string, parts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { ...parts, timeZone }).format(d)

/** The operator's day or time, in that city's own time zone. */
export function returnDay(promised: string, tz: string): string {
  const day = { weekday: 'short', month: 'short', day: 'numeric' } as const
  return DAY_ONLY.test(promised) ? show(new Date(promised), 'UTC', day) : show(new Date(promised), tz, { ...day, hour: 'numeric', minute: '2-digit' })
}

/** The operator's day or time is over and the lift is still listed as out. */
export function isPast(promised: string, tz: string, now: Date): boolean {
  if (!DAY_ONLY.test(promised)) return new Date(promised) < now
  return promised < new Intl.DateTimeFormat('en-CA', { timeZone: tz, dateStyle: 'short' }).format(now)
}

/** Does the operator's way round work right now? It can need a lift that is on the same list of broken ones. */
export interface WayCheck {
  state: 'clear' | 'some' | 'broken'
  /** Every lift the way round names, and those of them that are out. */
  lifts: string[]
  out: string[]
  /** With 'some': the lifts that can be used in place of the broken ones. */
  instead: string[]
}

export function checkWay(via: string[][] | undefined, outages: CityOutage[]): WayCheck | null {
  if (!via?.length) return null
  const isOut = (id: string) => outages.some((o) => o.lift === id)
  const lifts = [...new Set(via.flat())]
  const out = lifts.filter(isOut)
  const broken = via.filter((need) => need.every(isOut))
  return {
    state: broken.length ? 'broken' : out.length ? 'some' : 'clear',
    lifts,
    out: broken.length ? [...new Set(broken.flat())] : out,
    instead: [...new Set(via.filter((need) => need.some(isOut)).flat())].filter((id) => !isOut(id)),
  }
}

/** "904", "904 and 903", "904, 903 and 907". */
export const list = (ids: string[], join = 'and') => (ids.length < 2 ? ids.join('') : `${ids.slice(0, -1).join(', ')} ${join} ${ids.at(-1)}`)

const WITHIN: Record<number, string> = { 60: '1 hour', 180: '3 hours', 360: '6 hours', 1440: '1 day' }
export const within = (min: number) => WITHIN[min] ?? `${min} minutes`
/** Judged on the whole percent the rider sees, so a "90%" is never coloured as an 89%. */
const whole = (c: number) => Math.round(c * 100) / 100
export const bandOf = (chance: number): Band => (whole(chance) >= RELY_AT ? 'rely' : whole(chance) >= 0.5 ? 'maybe' : 'unlikely')

/** One short answer. "Probably" always means 9 in 10, as on the New York pages. */
export function answerFor(odds: NonNullable<CityOutage['odds']>, horizons: number[], checked: Date, tz: string): string {
  const sure = odds.back.findIndex((c) => bandOf(c) === 'rely')
  if (sure >= 0) return `Probably back within ${within(horizons[sure])}`
  const last = odds.back[odds.back.length - 1]
  if (last >= 0.5 && odds.half !== null) {
    return `50-50 by ${show(new Date(checked.getTime() + odds.half * 60_000), tz, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`
  }
  return last > 1 - RELY_AT ? 'More likely than not, still out this time tomorrow' : 'Probably still out this time tomorrow'
}

/** The same for the narrow boxes: "under 1%" does not fit in one on a phone. */
export const shortPercent = (c: number) => percent(c).replace('under ', '<').replace('over ', '>')

/** Newest first: a lift that just broke is the one a rider is standing in front of. */
export const newestFirst = (a: CityOutage, b: CityOutage) => (b.since ?? b.seen ?? '').localeCompare(a.since ?? a.seen ?? '') || a.station.localeCompare(b.station)

export const percent = (c: number) => (c < 0.01 ? 'under 1%' : c > 0.99 ? 'over 99%' : `${Math.round(c * 100)}%`)
