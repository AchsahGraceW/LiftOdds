import { describe, expect, it } from 'vitest'
import type { LiftRow, LiveFile, LiveOutage } from './data'
import type { Row } from './model'
import { type Trip, bookedAhead, breakdowns, checkTrip, parseTrip, tripPath } from './trip'

const now = new Date('2027-01-04T15:00:00Z')
const inMin = (m: number) => new Date(now.getTime() + m * 60000).toISOString()
const lift = (id: string, c: string, h?: LiftRow['h']): LiftRow => ({ id, c, s: `Station ${c}`, l: ['A'], a: 'street', b: 'mezzanine', t: 'Street to mezzanine', h })
const lifts = [lift('EL1', 'A', [30, 1, 0.98]), lift('EL2', 'A', [12, 0, 0.99]), lift('EL3', 'B'), lift('EL4', 'C')]
const out = (id: string, reason = 'Repair'): LiveOutage => ({ lift: id, station: '', lines: 'A', serving: '', reason, since: inMin(-30), promised: inMin(30) })
// 50 similar repairs: 35 back 10 minutes from now, the rest after 10 hours.
const baseline: Row[] = Array.from({ length: 50 }, (_, i) => ['Repair', 60, i < 35 ? 40 : 600, 1, `EL${i}@20180101T1200Z`])
const trip = (t: Partial<Trip>): Trip => ({ stops: ['A', 'B'], goInMin: 180, stayMin: null, skip: [], ...t })
const check = (t: Partial<Trip>, live: Partial<LiveFile> = {}) =>
  checkTrip({ trip: trip(t), lifts, live: { checked_at: inMin(-1), out_now: [], planned: [], ...live }, odds: null, baseline, now })

describe('checkTrip', () => {
  it('is clear only when no lift at these stations is out', () => {
    expect(check({}, { out_now: [out('EL4')] })).toEqual({ stale: false, troubles: [], overall: 'clear' })
  })

  it('a lift out now is never fine for a trip now', () => {
    expect(check({ goInMin: 0 }, { out_now: [out('EL1')] }).overall).toBe('unlikely')
  })

  it('answers the way there and the way back separately, and the worst one wins', () => {
    const v = check({ goInMin: 180, stayMin: 480 }, { out_now: [out('EL3')] })
    expect(v.troubles[0].legs.map((l) => [l.way, l.band])).toEqual([['there', 'maybe'], ['back', 'rely']])
    expect(v.overall).toBe('maybe')
  })

  it('finds planned work that has not started yet but will hit the way back', () => {
    const work: LiveOutage = { ...out('EL2', 'Planned Work'), since: inMin(400), promised: inMin(900) }
    expect(check({ goInMin: 60 }, { planned: [work] }).overall).toBe('clear')
    const v = check({ goInMin: 60, stayMin: 480 }, { planned: [work] })
    expect(v.troubles[0].legs.map((l) => l.booked !== null)).toEqual([false, true])
    expect(v.overall).toBe('unlikely')
  })

  it('a lift the rider does not use stays listed but does not count', () => {
    const v = check({ skip: ['EL1'] }, { out_now: [out('EL1')] })
    expect(v.troubles[0].skipped).toBe(true)
    expect(v.overall).toBe('clear')
  })

  it('says unknown, not fine, when there is no history for an outage', () => {
    const v = checkTrip({ trip: trip({}), lifts, live: { checked_at: inMin(-1), out_now: [out('EL1')], planned: [] }, odds: null, baseline: [], now })
    expect(v.overall).toBe('unknown')
  })

  it('old or missing data gives no answer', () => {
    expect(check({}, { checked_at: inMin(-30) }).stale).toBe(true)
    expect(checkTrip({ trip: trip({}), lifts, live: null, odds: null, baseline, now }).stale).toBe(true)
  })
})

describe('the trip link', () => {
  it('survives a round trip', () => {
    for (const t of [trip({}), trip({ stayMin: 240, skip: ['EL1', 'EL2'] }), trip({ stops: ['A'], goInMin: 0 })]) {
      const [, , stops, times, skip] = tripPath(t).split('/')
      expect(parseTrip(stops, times, skip)).toEqual(t)
    }
  })
  it('with no stations is just /trip', () => {
    expect(tripPath(trip({ stops: [] }))).toBe('/trip')
  })
  it('ignores nonsense', () => {
    expect(parseTrip('A,A,B,C,D,E', '7-9')).toEqual({ stops: ['A', 'B', 'C', 'D'], goInMin: 0, stayMin: null, skip: [] })
    expect(parseTrip()).toEqual({ stops: [], goInMin: 0, stayMin: null, skip: [] })
  })
})

it('lists booked work at the rider\'s stations only, soonest first, one entry per closure', () => {
  const work = (id: string, from: number): LiveOutage => ({ ...out(id, 'Maintenance'), since: inMin(from), promised: inMin(from + 480) })
  const live = { checked_at: inMin(0), out_now: [], planned: [work('EL3', 9000), work('EL1', 5000), work('EL2', 5000), work('EL4', 100), work('EL1', -60)] }
  expect(bookedAhead(['A', 'B'], lifts, live, now).map((b) => b.lifts.map((l) => l.id))).toEqual([['EL1', 'EL2'], ['EL3']])
})

it('adds up breakdowns only for lifts with a history', () => {
  expect(breakdowns(lifts)).toEqual({ lifts: 2, total: 42, worst: lifts[0] })
  expect(breakdowns([lifts[2]])).toEqual({ lifts: 0, total: 0, worst: null })
})
