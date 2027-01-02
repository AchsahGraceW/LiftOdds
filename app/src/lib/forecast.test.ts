import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { LiftRow, LiveFile, LiveOutage, NetworkFile, StationsFile } from './data'
import { forecastAt, longestOut, overdue, steps, watch } from './forecast'
import type { Row } from './model'
import { EMPTY_TRIP, checkTrip } from './trip'

const json = <T>(f: string) => JSON.parse(readFileSync(new URL(`../../public/data/${f}`, import.meta.url), 'utf8')) as T
const now = new Date('2027-01-04T15:10:00Z')
const inMin = (m: number) => new Date(now.getTime() + m * 60000)
const iso = (m: number) => inMin(m).toISOString()
const lift = (id: string, c: string): LiftRow => ({ id, c, s: `Station ${c}`, l: ['A'], a: 'street', b: 'mezzanine', t: '' })
const lifts = [lift('EL1', 'A'), lift('EL2', 'A'), lift('EL3', 'B'), lift('EL4', 'C'), lift('EL5', 'D')]
const out = (id: string, x: Partial<LiveOutage> = {}): LiveOutage => ({ lift: id, station: '', lines: 'A', serving: '', reason: 'Repair', since: iso(-30), promised: iso(30), ...x })
// 50 similar repairs: 35 back 10 minutes from now, 12 more after 5 hours, the last 3 after 2 days.
const baseline: Row[] = Array.from({ length: 50 }, (_, i) => ['Repair', 60, i < 35 ? 40 : i < 47 ? 330 : 2880, 1, `EL${i}@20180101T1200Z`])
const live: LiveFile = {
  checked_at: iso(-1),
  out_now: [out('EL1'), out('EL3', { reason: 'Planned Work', promised: iso(200) })],
  planned: [out('EL2', { reason: 'Maintenance', since: iso(600), promised: iso(900) }), out('EL4', { reason: 'Maintenance', since: iso(120), promised: iso(240) })],
}
const watched = watch({ lifts, live, odds: null, baseline, now })
const states = (m: number) => Object.fromEntries(forecastAt(watched, now, inMin(m)).map((s) => [s.id, s.state]))

describe('the forecast', () => {
  it('now: every lift that is out counts as out, and nothing else is listed', () => {
    expect(states(0)).toEqual({ A: 'unlikely', B: 'unlikely' })
  })
  it('later: repairs become likelier to be back, and planned work never becomes a promise', () => {
    expect(states(60)).toMatchObject({ A: 'maybe', B: 'unlikely' })
    expect(states(400)).toEqual({ A: 'rely', B: 'maybe' })
  })
  it('booked work closes a working lift only while it lasts, and from an hour before', () => {
    expect(states(30)).not.toHaveProperty('C')
    expect(states(60)).toHaveProperty('C', 'unlikely')
    expect(states(240)).not.toHaveProperty('C')
  })
  it('a station is as good as its worst lift', () => {
    const a = forecastAt(watched, now, inMin(700)).find((s) => s.id === 'A')!
    expect(a.state).toBe('unlikely')
    expect(a.lifts.map((l) => l.state).sort()).toEqual(['rely', 'unlikely'])
  })
  it('with no history it says unknown, never fine', () => {
    const w = watch({ lifts, live, odds: null, baseline: [], now })
    expect(forecastAt(w, now, inMin(300)).find((s) => s.id === 'A')?.state).toBe('unknown')
  })
  it('agrees with the trip check at every station and time', () => {
    for (const min of [0, 60, 180, 360, 1440])
      for (const id of ['A', 'B', 'C', 'D']) {
        const trip = checkTrip({ trip: { ...EMPTY_TRIP, stops: [id], goInMin: min }, lifts, live, odds: null, baseline, now })
        expect(states(min)[id] ?? 'clear', `${id} in ${min} min`).toBe(trip.overall)
      }
  })
})

it('steps: now, then each half hour on the clock for 24 hours', () => {
  const s = steps(now)
  expect(s.length).toBe(49)
  expect(s[0]).toBe(now)
  expect(s[1].toISOString()).toBe('2027-01-04T15:30:00.000Z')
  expect(s[48].toISOString()).toBe('2027-01-05T15:00:00.000Z')
})

it('finds signs that are already wrong, and the lift out the longest', () => {
  const x: LiveFile = { ...live, out_now: [out('EL1', { promised: iso(-90), since: iso(-900) }), out('EL2', { promised: iso(-5) }), out('EL3', { promised: null }), out('EL4')] }
  expect(overdue(x, now).map((o) => [o.outage.lift, o.lateMin])).toEqual([['EL1', 90], ['EL2', 5]])
  expect(longestOut(x)?.lift).toBe('EL1')
  expect(longestOut({ ...live, out_now: [] })).toBeNull()
})

describe('the map file', () => {
  const net = json<NetworkFile>('network.json')
  const { lifts: real } = json<StationsFile>('stations.json')
  it('has every station with a step-free lift, except on Staten Island', () => {
    const on = new Set(net.stations.map((s) => s[0]))
    const missing = [...new Set(real.filter((l) => !on.has(l.c)).map((l) => l.s))]
    expect(missing).toEqual(['New Dorp'])
  })
  it('keeps every station inside the frame and no two on the same spot', () => {
    const [w, h] = net.size
    expect(net.stations.every(([, , x, y]) => x > 0 && x < w && y > 0 && y < h)).toBe(true)
    expect(new Set(net.stations.map(([, , x, y]) => `${x},${y}`)).size).toBe(net.stations.length)
  })
})
