import { describe, expect, it } from 'vitest'
import { answer, curveFrom, decide, MAX_WAIT_MIN, sentence } from './decide'

// Curve where a fraction p of outages come back by minute k (uniformly from 1..k), the rest never.
function curve(p: number, k: number, len = 61): number[] {
  return Array.from({ length: len }, (_, m) => (m === 0 ? 1 : 1 - p * Math.min(m, k) / k))
}
// Curve where a fraction p is back exactly at minute k.
function stepCurve(p: number, k: number, len = 61): number[] {
  return Array.from({ length: len }, (_, m) => (m >= k ? 1 - p : 1))
}

describe('decide: worked examples from the plan (other route costs 25 extra minutes)', () => {
  it('20% back within 25 minutes -> GO, lose 25', () => {
    const d = decide(curve(0.2, 25), 25)
    expect(d.say).toBe('GO')
    expect(d.cost).toBe(25)
  })

  it('70% back within 10 minutes -> WAIT up to 10, lose 14', () => {
    // Returns spread evenly over 10 minutes: 6.5 minutes waited on average + 0.3 x 25 = 14.
    const d = decide(curve(0.7, 10), 25)
    expect(d.say).toBe('WAIT')
    expect(d.wait).toBe(10)
    expect(d.cost).toBeCloseTo(14, 6)
  })

  it('all returns at one moment: wait for it, pay the full wait', () => {
    // 70% back exactly at minute 10: 9.65 minutes waited (trapezoid) + 0.3 x 25 = 17.15.
    const d = decide(stepCurve(0.7, 10), 25)
    expect(d.say).toBe('WAIT')
    expect(d.cost).toBeCloseTo(17.15, 6)
  })

  it('65% back within 20 minutes, spread out -> CLOSE CALL', () => {
    const d = decide(curve(0.65, 20), 25)
    expect(d.say).toBe('CLOSE CALL')
    expect(d.wait).toBe(20)
    expect(d.cost).toBeCloseTo(22.25, 2)
    expect(d.saved).toBeLessThan(5)
  })
})

describe('decide: required properties', () => {
  it('if the lift will never return, always GO', () => {
    for (const r of [1, 10, 30, 90]) expect(decide(new Array(61).fill(1), r).say).toBe('GO')
  })

  it('if the other route adds 0 minutes, always GO', () => {
    for (const p of [0.1, 0.5, 0.99]) expect(decide(curve(p, 5), 0).say).toBe('GO')
  })

  it('when the lift gets likelier to return, GO never replaces WAIT', () => {
    const rank = { GO: 0, 'CLOSE CALL': 1, WAIT: 2 } as const
    for (const r of [10, 25, 45]) {
      let prev = -1
      for (let p = 0; p <= 1.0001; p += 0.05) {
        const say = rank[decide(curve(Math.min(p, 1), 15), r).say]
        expect(say).toBeGreaterThanOrEqual(prev === 2 ? 1 : prev) // may wobble between WAIT/CLOSE CALL, never drop to GO
        if (prev >= 1) expect(say).toBeGreaterThan(0)
        prev = say
      }
    }
  })

  it('when the other route gets longer, the average time lost never gets smaller', () => {
    const c = curve(0.5, 20)
    let prev = -Infinity
    for (let r = 0; r <= 90; r += 5) {
      const cost = decide(c, r).cost
      expect(cost).toBeGreaterThanOrEqual(prev - 1e-9)
      prev = cost
    }
  })

  it('never suggests waiting more than 60 minutes', () => {
    const slow = Array.from({ length: 200 }, (_, m) => (m >= 120 ? 0 : 1))
    expect(decide(slow, 500).wait).toBeLessThanOrEqual(MAX_WAIT_MIN)
  })
})

describe('safety rules', () => {
  const now = new Date('2027-01-05T15:00:00Z') // 10 AM New York
  const fresh = new Date(now.getTime() - 60000)
  const base = { now, checkedAt: fresh, curve: stepCurve(0.7, 10), rerouteMin: 25 }

  it('stale data: no verdict after 10 minutes', () => {
    const a = answer({ ...base, checkedAt: new Date(now.getTime() - 11 * 60000) })
    expect(a.decision).toBeNull()
    expect(a.block?.kind).toBe('stale')
  })

  it('no check at all counts as stale', () => {
    expect(answer({ ...base, checkedAt: null }).block?.kind).toBe('stale')
  })

  it('too little data: no verdict', () => {
    const a = answer({ ...base, curve: null, oddsNote: 'Fewer than 10 outages recorded' })
    expect(a.decision).toBeNull()
    expect(a.block?.kind).toBe('too_little_data')
  })

  it('planned work lasting hours: GO and show the schedule', () => {
    const a = answer({ ...base, plannedWork: { until: '2027-01-06T10:00:00Z', hoursLeft: 19 } })
    expect(a.decision?.say).toBe('GO')
    expect(a.block?.kind).toBe('planned_work')
  })

  it('no other route: never WAIT as if it were a choice', () => {
    const a = answer({ ...base, noOtherRoute: true })
    expect(a.decision).toBeNull()
    expect(a.block?.kind).toBe('no_other_route')
  })

  it('late night warning after 11 PM New York', () => {
    expect(answer({ ...base, now: new Date('2027-01-06T04:30:00Z') }).lateNight).toBe(true) // 11:30 PM NY
    expect(answer(base).lateNight).toBe(false)
  })

  it('normal case gives a verdict', () => {
    expect(answer(base).decision?.say).toBe('WAIT')
  })
})

describe('words on the screen', () => {
  const now = new Date('2027-01-05T19:00:00Z') // 2:00 PM New York
  it('WAIT gives a leave-by time and the count', () => {
    const s = sentence({ say: 'WAIT', wait: 10, cost: 14, saved: 11 }, 25, { backWithinWait: 28, backWithinReroute: 30, n: 40 }, now)
    expect(s.head).toBe('WAIT, but only until 2:10 PM')
    expect(s.body).toContain('28 of 40')
  })
  it('GO states the extra minutes and the count', () => {
    const s = sentence({ say: 'GO', wait: 0, cost: 25, saved: 0 }, 25, { backWithinWait: 0, backWithinReroute: 8, n: 40 }, now)
    expect(s.body).toBe('Take the other way. It adds about 25 minutes. Only 8 of 40 similar repairs finished that quickly.')
  })
})

describe('curveFrom', () => {
  it('conditions on time already out: S(e+t)/S(e)', () => {
    const steps: [number, number][] = [[60, 0.6], [120, 0.4], [180, 0.3]]
    const c = curveFrom(steps, 120, 60)!
    expect(c[0]).toBe(1)
    expect(c[60]).toBeCloseTo(0.75, 6) // 0.3 / 0.4
  })
  it('returns null when nothing in the data lasted that long', () => {
    expect(curveFrom([[10, 0]], 30)).toBeNull()
  })
})
