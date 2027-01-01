import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { LiftRow, PlacesFile } from './data'
import { DAY } from './day'
import type { Row } from './model'
import { knownAt, startOf } from './model'
import { miles, monthAt, nearby, offset, often, ranking, recordOf, stationsOf, steps } from './places'
import { toggled } from './saved'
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

describe('the station page', () => {
  const lifts = load<{ lifts: LiftRow[] }>('stations.json').lifts
  const at = (c: string, line: string | null) => steps(lifts.filter((l) => l.c === c), line).map((g) => [g.title, g.lifts.map((l) => l.id)])
  it('orders lifts from the street to the train', () => {
    expect(at('153', null)).toEqual([['From the street', ['EL142']], ['To the trains', ['EL143', 'EL144']]])
  })
  it('a train shows only its own lifts, and every lift is shown for "Any"', () => {
    expect(at('611', 'A').flatMap((g) => g[1])).toEqual(['EL288X', 'EL289X', 'EL291X', 'EL290X'])
    for (const [id, s] of stationsOf(lifts)) expect(at(id, null).flatMap((g) => g[1]).length).toBe(s.lifts.length)
  })
  it('says how often in everyday words', () => {
    expect([often(155), often(30), often(7)]).toEqual(['about 3 a week', 'about 3 a month', '7 in the year'])
  })
  it('knows which way a nearby station is', () => {
    expect(offset([40.75, -73.99], [40.76, -73.99]).wind).toBe('north')
    expect(offset([40.75, -73.99], [40.75, -74.01]).wind).toBe('west')
  })
  it('keeps the newest six saved stations', () => {
    expect(toggled(['a', 'b'], 'a')).toEqual(['b'])
    expect(toggled(['1', '2', '3', '4', '5', '6'], '7')).toEqual(['7', '1', '2', '3', '4', '5'])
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
