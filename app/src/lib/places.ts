// Each station's own record over 24 months, and stations nearby to use instead.
import type { LiftRow, PlacesFile } from './data'

export interface Station {
  id: string
  name: string
  lines: string[]
  lifts: LiftRow[]
}

/** One entry per station complex. */
export function stationsOf(lifts: LiftRow[]): Map<string, Station> {
  const m = new Map<string, Station>()
  for (const l of lifts) {
    const s = m.get(l.c) ?? { id: l.c, name: l.s, lines: [], lifts: [] }
    if (!s.name.split(' / ').includes(l.s)) s.name += ` / ${l.s}`
    s.lines = [...new Set([...s.lines, ...l.l])]
    s.lifts.push(l)
    m.set(l.c, s)
  }
  return m
}

export interface StationRecord {
  /** Lifts with a record. */
  lifts: number
  breakdowns: number
  breakdownsBefore: number
  trapped: number
  /** Breakdowns per lift, so a station with eight lifts is not blamed for having eight. */
  perLift: number
  /** Hours out per lift, planned work included. */
  hoursPerLift: number
}

const sum = (a: number[]) => a.reduce((n, x) => n + x, 0)

/** The last 12 months, or null when the MTA publishes no record: missing, never "perfect". */
export function recordOf(places: PlacesFile | null, id: string): StationRecord | null {
  const p = places?.stations[id]
  if (!p?.b || !p.o || !p.n) return null
  const breakdowns = sum(p.b.slice(-12))
  return {
    lifts: p.n,
    breakdowns,
    breakdownsBefore: sum(p.b.slice(0, -12)),
    trapped: p.t ?? 0,
    perLift: breakdowns / p.n,
    hoursPerLift: sum(p.o.slice(-12)) / p.n,
  }
}

/** Every station with a record, the ones whose lifts break most first. */
export function ranking(places: PlacesFile): { id: string; record: StationRecord }[] {
  return Object.keys(places.stations)
    .map((id) => ({ id, record: recordOf(places, id) }))
    .filter((r): r is { id: string; record: StationRecord } => r.record !== null)
    .sort((a, b) => b.record.perLift - a.record.perLift)
}

/** Straight-line miles between two points. */
export function miles([lat1, lon1]: [number, number], [lat2, lon2]: [number, number]): number {
  const rad = Math.PI / 180
  const h = Math.sin(((lat2 - lat1) * rad) / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lon2 - lon1) * rad) / 2) ** 2
  return 2 * 3958.8 * Math.asin(Math.sqrt(h))
}

/** The closest other stations with lifts. Distance is a straight line, never a promised route. */
export function nearby(places: PlacesFile, id: string, max = 4, within = 1.5): { id: string; miles: number }[] {
  const here = places.stations[id]?.ll
  if (!here) return []
  return Object.entries(places.stations)
    .filter(([other]) => other !== id)
    .map(([other, p]) => ({ id: other, miles: miles(here, p.ll) }))
    .filter((x) => x.miles <= within)
    .sort((a, b) => a.miles - b.miles)
    .slice(0, max)
}

/** "2024-12" plus i months. */
export function monthAt(first: string, i: number): Date {
  const [y, m] = first.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1 + i, 15))
}

/** The lifts for one train (or all), in the order a rider meets them coming in. This groups lifts by
 *  the floors they join. It does not say which ones a rider must use: the map cannot always tell. */
export function steps(lifts: LiftRow[], line: string | null): { title: string; lifts: LiftRow[] }[] {
  const mine = line ? lifts.filter((l) => l.l.includes(line)) : lifts
  const kinds = (l: LiftRow) => [l.a, l.b].map((x) => x?.split(':')[0])
  const groups = [
    { title: 'From the street', lifts: [] as LiftRow[] },
    { title: 'To the trains', lifts: [] as LiftRow[] },
    { title: 'Between levels', lifts: [] as LiftRow[] },
  ]
  for (const l of mine) {
    const k = kinds(l)
    const i = l.u || !l.a || !l.b ? 2 : k.includes('street') ? 0 : k.filter((x) => x === 'platform').length === 1 ? 1 : 2
    groups[i].lifts.push(l)
  }
  return groups.filter((g) => g.lifts.length)
}

/** "about 3 a week": a yearly count in words a rider can feel. */
export function often(perYear: number): string {
  if (perYear >= 78) return `about ${Math.round(perYear / 52)} a week`
  if (perYear >= 18) return `about ${Math.round(perYear / 12)} a month`
  return `${perYear} in the year`
}

const WINDS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']

/** East and north of `from`, in miles, and the compass word. */
export function offset(from: [number, number], to: [number, number]): { east: number; north: number; wind: string } {
  const north = (to[0] - from[0]) * 69.05
  const east = (to[1] - from[1]) * 69.17 * Math.cos((from[0] * Math.PI) / 180)
  const turn = (Math.atan2(east, north) * 180) / Math.PI
  return { east, north, wind: WINDS[Math.round(((turn + 360) % 360) / 45) % 8] }
}
