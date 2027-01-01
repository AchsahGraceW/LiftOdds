import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { type Row, knownAt, odds, pickSource, startOf } from './model'

interface Case {
  reason: string
  promised: number | null
  elapsed: number
  half: number | null
  want: { chances: number[]; back: number[]; n: number; widened: boolean } | null
}
const shared = JSON.parse(readFileSync(new URL('../../../tests/fixtures/model_cases.json', import.meta.url), 'utf8')) as {
  rows: Row[]
  horizons: number[]
  cases: Case[]
}

describe('the browser gives the same odds as jobs/model.py', () => {
  for (const c of shared.cases) {
    it(`${c.reason}, promised ${c.promised} min, out ${c.elapsed} min`, () => {
      const got = odds(shared.rows, c.reason, c.promised, c.elapsed)
      if (!c.want) return expect(got).toBeNull()
      expect(got?.n).toBe(c.want.n)
      expect(got?.widened).toBe(c.want.widened)
      shared.horizons.forEach((h, i) => {
        expect(got!.chance(h)).toBeCloseTo(c.want!.chances[i], 3)
        expect(got!.back(h)).toBe(c.want!.back[i])
      })
      expect(got!.timeFor(0.5)).toBe(c.half)
    })
  }
})

const rows = (n: number, lasted: number): Row[] => Array.from({ length: n }, (_, i) => ['Repair', 60, lasted, 1, `EL${i}@20180301T1200Z`])

describe('which outages to learn from', () => {
  it('uses our own recording only once it holds 50 outages like this one', () => {
    expect(pickSource(rows(49, 90), rows(60, 90), 'Repair', 0).source).toBe('baseline_2018')
    expect(pickSource(rows(50, 90), rows(60, 90), 'Repair', 0).source).toBe('recording')
  })

  it('never lets a replay see the future', () => {
    const at = new Date('2018-03-01T13:00:00Z')
    const past: Row = ['Repair', 60, 30, 1, 'EL1@20180301T1200Z']
    const open: Row = ['Repair', 60, 500, 1, 'EL2@20180301T1200Z']
    const future: Row = ['Repair', 60, 30, 1, 'EL3@20180301T1400Z']
    expect(knownAt([past, open, future], at)).toEqual([past, ['Repair', 60, 60, 0, 'EL2@20180301T1200Z']])
  })

  it('reads the start time out of an outage id', () => {
    expect(startOf('EL107@20180420T1330Z').toISOString()).toBe('2018-04-20T13:30:00.000Z')
    expect(Number.isNaN(startOf('nonsense').getTime())).toBe(true)
  })
})
