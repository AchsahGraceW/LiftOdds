import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { LiftRow, PlacesFile } from './data'
import { DAY } from './day'
import type { Row } from './model'
import { knownAt, startOf } from './model'
import { miles, monthAt, nearby, ranking, recordOf, stationsOf } from './places'
import { nyClock } from './time'
import { look } from './verdict'

const load = <T,>(name: string) => JSON.parse(readFileSync(new URL(`../../public/data/${name}`, import.meta.url), 'utf8')) as T
const real = load<PlacesFile>('places.json')
const year = (n: number) => Array.from({ length: 12 }, () => n)
const made: PlacesFile = {
  meta: { months: ['2025-01', '2026-12'], fetched_at: '' },
  stations: {
    a: { ll: [40.75, -73.99], ada: 1, n: 2, b: [...year(1), ...year(3)], o: [...year(10), ...year(20)], t: 4 },
    b: { ll: [40.76, -73.99], ada: 1, n: 1, b: [...year(1), ...year(2)], o: [...year(1), ...year(1)], t: 0 },
    c: { ll: [40.751, -73.99], ada: 1 },
  },
}

describe('station records', () => {
  it('counts per lift, and keeps the year before apart', () => {
    expect(recordOf(made, 'a')).toEqual({ lifts: 2, breakdowns: 36, breakdownsBefore: 12, trapped: 4, perLift: 18, hoursPerLift: 120 })
  })
  it('no published record is null, never zero breakdowns', () => {
    expect(recordOf(made, 'c')).toBeNull()
    expect(ranking(made).map((r) => r.id)).toEqual(['b', 'a'])
  })
  it('finds the closest stations first', () => {
    expect(nearby(made, 'a').map((n) => n.id)).toEqual(['c', 'b'])
    expect(nearby(made, 'nowhere')).toEqual([])
    expect(miles([40.75, -73.99], [40.76, -73.99])).toBeCloseTo(0.69, 1)
  })
  it('names months across a year end', () => {
    expect(monthAt('2024-12', 1).toISOString().slice(0, 7)).toBe('2025-01')
  })
  it('the published file covers every station in the lift map, 24 months each', () => {
    const ids = [...stationsOf(load<{ lifts: LiftRow[] }>('stations.json').lifts).keys()]
    expect(ids.filter((id) => !real.stations[id])).toEqual([])
    expect(Object.values(real.stations).every((s) => !s.b || (s.b.length === 24 && s.o?.length === 24))).toBe(true)
  })
})

it('the home page demo shows what the model really said about that real outage', () => {
  const rows = load<{ rows: Row[] }>('baseline.json').rows
  const row = rows.find((r) => r[4] === DAY.id)!
  const start = startOf(row[4])
  const at = (min: number) => new Date(start.getTime() + min * 60000)
  const now = at(DAY.ask)
  const l = look({
    outage: { lift: '', station: '', lines: '', serving: '', reason: row[0], since: start.toISOString(), promised: at(row[1]!).toISOString() },
    odds: null, baseline: knownAt(rows, now), now,
  } as Parameters<typeof look>[0])
  expect([row[1], row[2]]).toEqual([DAY.sign, DAY.back])
  expect(nyClock(l.half!)).toBe(nyClock(at(DAY.ours)))
})
