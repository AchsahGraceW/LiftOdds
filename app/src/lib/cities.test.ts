import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { EMERGENCY, answerFor, bandOf, checkWay, everywhere, isOld, isPast, list, newestFirst, percent, returnDay, shortPercent, tally, toldWhen } from './cities'
import type { BostonFile, CitiesFile, City, LiveFile } from './data'

const now = new Date('2027-01-08T17:00:00Z')
const city = (x: Partial<City>): City => ({ id: 'x', name: 'X', country: 'Y', tz: 'America/Chicago', checked_at: now.toISOString(), ok: true, lifts: null, outages: [], recorded: 0, basis: null, ...x })
const H = [60, 180, 360, 1440]
const say = (back: number[], half: number | null = 300) => answerFor({ n: 50, back, half }, H, now, 'America/New_York')

test('every city has an emergency number, and 911 is given only where it works', () => {
  const file = JSON.parse(readFileSync('public/data/cities.json', 'utf8')) as CitiesFile
  expect(file.cities).toHaveLength(8)
  for (const c of file.cities) {
    const right = { 'United States': '911', Canada: '911', 'United Kingdom': '999' }[c.country] ?? '112'
    expect(`${c.name} ${EMERGENCY[c.id]}`).toBe(`${c.name} ${right}`)
  }
})

describe('what riders are told', () => {
  test('a day beats a rough period, and no words at all count as nothing', () => {
    expect(toldWhen({ lift: 'a', station: 's', promised: '2027-01-08', about: '2030' })).toBe('time')
    expect(toldWhen({ lift: 'a', station: 's', about: '2030' })).toBe('rough')
    expect(toldWhen({ lift: 'a', station: 's' })).toBe('none')
  })

  test('a day stays that day in every time zone, and a time is the city\'s own', () => {
    expect(returnDay('2027-01-08', 'America/Chicago')).toBe('Fri, Jan 8')
    expect(returnDay('2027-01-08T05:30:00Z', 'America/Chicago')).toBe('Thu, Jan 7, 11:30 PM')
  })

  test('a day has passed only once it is over in that city', () => {
    expect(isPast('2027-01-08', 'America/Chicago', now)).toBe(false)
    expect(isPast('2027-01-08', 'America/Chicago', new Date('2027-01-09T05:59:00Z'))).toBe(false) // 11:59 PM there
    expect(isPast('2027-01-08', 'America/Chicago', new Date('2027-01-09T06:01:00Z'))).toBe(true)
    expect(isPast('2027-01-08T16:59:00Z', 'America/Chicago', now)).toBe(true)
  })
})

describe('the answer', () => {
  test('"probably" always means 9 in 10', () => {
    expect(say([0.2, 0.5, 0.91, 0.99])).toBe('Probably back within 6 hours')
    expect(say([0, 0, 0.02, 0.09])).toBe('Probably still out this time tomorrow')
  })

  test('in between, it gives an even-chance time in the city\'s own clock, or says it is more likely still out', () => {
    expect(say([0.2, 0.4, 0.6, 0.8])).toBe('50-50 by Fri 5:00 PM')
    expect(say([0, 0.1, 0.2, 0.4], 2000)).toBe('More likely than not, still out this time tomorrow')
  })

  test('words, colour and number agree at the edge', () => {
    expect([percent(0.898), bandOf(0.898), say([0, 0, 0, 0.898])]).toEqual(['90%', 'rely', 'Probably back within 1 day'])
    expect([percent(0.003), percent(0.999)]).toEqual(['under 1%', 'over 99%'])
    expect([shortPercent(0.003), shortPercent(0.5), shortPercent(0.999)]).toEqual(['<1%', '50%', '>99%'])
  })
})

describe('the way round', () => {
  const out = (...ids: string[]) => ids.map((lift) => ({ lift, station: 's' }))

  test('is fine while every lift it needs is off the broken list', () => {
    expect(checkWay([['904'], ['903']], out('905'))).toEqual({ state: 'clear', lifts: ['904', '903'], out: [], instead: [] })
    expect(checkWay([], out('905'))).toBeNull()
    expect(checkWay(undefined, out('905'))).toBeNull()
  })

  test('is broken when one needed lift is out, and names only that one', () => {
    expect(checkWay([['904'], ['903'], ['701', '702']], out('903', '701'))).toMatchObject({ state: 'broken', out: ['903'] })
  })

  test('"702 or 703" still works while one of them does', () => {
    expect(checkWay([['701', '702', '703']], out('701'))).toMatchObject({ state: 'some', out: ['701'], instead: ['702', '703'] })
    expect(checkWay([['702', '703']], out('702', '703'))).toMatchObject({ state: 'broken', out: ['702', '703'] })
  })

  test('lists lifts in plain words', () => {
    expect([list(['904']), list(['904', '903']), list(['701', '702', '703'], 'or')]).toEqual(['904', '904 and 903', '701, 702 or 703'])
  })
})

test('New York joins from its own feed, and the counts add up', () => {
  const o = (lift: string, reason: string) => ({ lift, station: 's', lines: '', serving: '', reason, since: null, promised: '2027-01-09T00:00:00Z' })
  const live: LiveFile = { checked_at: now.toISOString(), planned: [], out_now: [o('EL1', 'Repair'), o('EL2', 'Planned Work')] }
  const file: CitiesFile = { checked_at: now.toISOString(), horizons: H, needs: 50, cities: [
    city({ country: 'France', outages: [{ lift: '1', station: 's' }, { lift: '2', station: 's' }, { lift: '3', station: 's', about: '2030' }] }),
    city({ country: 'United States' }),
  ] }
  const all = everywhere(file, live, 398)
  expect(all.map((c) => c.name)).toEqual(['X', 'New York', 'X'])
  expect(all[1].outages.map((x) => x.planned)).toEqual([false, true])
  expect(tally(all)).toEqual({ out: 5, time: 2, rough: 1, none: 2, systems: 3, countries: 2 })
  expect(everywhere(null, null, 398)).toEqual([])
})

test('the lift that broke last comes first', () => {
  const o = (lift: string, since?: string, seen?: string) => ({ lift, station: lift, since, seen })
  expect([o('a', '2026-10-01T00:00:00Z'), o('b'), o('c', undefined, '2027-01-02T00:00:00Z'), o('d', '2027-01-03T00:00:00Z')].sort(newestFirst).map((x) => x.lift)).toEqual(['d', 'c', 'a', 'b'])
})

test('a list is old after an hour', () => {
  expect(isOld(city({}), new Date(now.getTime() + 59 * 60_000))).toBe(false)
  expect(isOld(city({}), new Date(now.getTime() + 61 * 60_000))).toBe(true)
})

test('the bundled copies hold what the page says', () => {
  const read = <T,>(name: string) => JSON.parse(readFileSync(`public/data/${name}.json`, 'utf8')) as T
  const cities = read<CitiesFile>('cities')
  expect(cities.cities.map((c) => c.id).sort()).toEqual(['boston', 'chicago', 'cologne', 'france', 'london', 'philadelphia', 'toronto', 'vienna'])
  expect(cities.horizons).toEqual(H)
  const boston = read<BostonFile>('boston')
  expect(boston.ways_2026.that_lift_was_out).toBeLessThan(boston.ways_2026.needed_another_lift)
  expect(boston.ways_2026.closures).toBeGreaterThanOrEqual(boston.years['2026'].outages) // planned work is in there too
  expect(boston.most_2026).toHaveLength(10)
  expect(boston.most_2026.every((l) => boston.lifts_2026[l.lift][0] === l.times)).toBe(true)
  const t = boston.test_2026
  expect(Math.max(...t.calibration.map((c) => Math.abs(c.said - c.happened)))).toBeLessThan(0.06)
  expect(t.calibration.reduce((a, c) => a + c.n, 0)).toBe(t.checks)
  expect(t.answered).toBe(t.riders)
})
