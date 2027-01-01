import { describe, expect, it } from 'vitest'
import type { LiveOutage, OddsFile } from './data'
import type { Row } from './model'
import { buildPlan, buildVerdict, look } from './verdict'

const now = new Date('2027-01-05T19:00:00Z') // 2 PM New York
const outage: LiveOutage = {
  lift: 'EL143', station: '125 St', lines: 'A/C/B/D', serving: '', reason: 'Repair',
  since: '2027-01-05T18:30:00Z', promised: '2027-01-05T19:30:00Z', // out 30 min, promised 1 h total
}
// 50 similar repairs: 35 (70%) done 10 minutes from now, the other 15 after 10 hours.
const rows: Row[] = Array.from({ length: 50 }, (_, i) => ['Repair', 60, i < 35 ? 40 : 600, 1, `EL${i}@20270101T1200Z`])
const odds: OddsFile = {
  model_version: 'similar50-v2', built_at: now.toISOString(), rows,
  counts: { outages: 50, usable: 50, finished: 50, still_open: 0 },
  promises: { n: 50, back_by_first_promise: 35, share: 0.7, median_first_error_min: 0 },
}
const ask = { outage, odds, baseline: null, now, checkedAt: new Date(now.getTime() - 40000) }

describe('buildVerdict: I need it now', () => {
  it('gives WAIT with a leave-by time when odds and reroute are known', () => {
    const v = buildVerdict({ ...ask, rerouteMin: 25 })
    expect(v.decision?.say).toBe('WAIT')
    expect(v.head).toBe('WAIT, but only until 2:10 PM')
    expect(v.body).toContain('35 of 50')
  })

  it('gives no verdict on stale data', () => {
    const v = buildVerdict({ ...ask, checkedAt: new Date(now.getTime() - 12 * 60000), rerouteMin: 25 })
    expect(v.decision).toBeNull()
    expect(v.block?.kind).toBe('stale')
  })

  it('falls back to the 2018 recording while ours is small, and says so', () => {
    const v = buildVerdict({ ...ask, odds: null, baseline: rows, rerouteMin: 25 })
    expect(v.decision?.say).toBe('WAIT')
    expect(v.look.source).toBe('baseline_2018')
  })

  it('falls back to the MTA promise when there are no past outages at all', () => {
    const v = buildVerdict({ ...ask, odds: null, rerouteMin: 25 })
    expect(v.decision).toBeNull()
    expect(v.look.note).toContain('MTA promise only')
  })

  it('says GO for planned work lasting hours', () => {
    const v = buildVerdict({ ...ask, outage: { ...outage, reason: 'Planned Work', promised: '2027-01-06T19:00:00Z' }, rerouteMin: 25 })
    expect(v.decision?.say).toBe('GO')
    expect(v.block?.kind).toBe('planned_work')
  })

  it('never offers WAIT when there is no other route', () => {
    const v = buildVerdict({ ...ask, rerouteMin: 25, noOtherRoute: true })
    expect(v.decision).toBeNull()
    expect(v.block?.kind).toBe('no_other_route')
  })

  it('waits for the rider to say the other-route time', () => {
    const v = buildVerdict({ ...ask, rerouteMin: null })
    expect(v.decision).toBeNull()
    expect(v.block).toBeNull()
  })
})

describe('buildPlan: I need it later', () => {
  it('only says "rely" at 90% or more', () => {
    expect(buildPlan({ ...ask, needInMin: 60 }).band).toBe('maybe') // 70%
    expect(buildPlan({ ...ask, needInMin: 60 }).back).toBe(35)
    expect(buildPlan({ ...ask, needInMin: 1440 }).band).toBe('rely')
    expect(buildPlan({ ...ask, needInMin: 5 }).band).toBe('unlikely')
  })

  it('shows what the sign says for the same moment', () => {
    expect(buildPlan({ ...ask, needInMin: 60 }).signSaysBack).toBe(true)
    expect(buildPlan({ ...ask, needInMin: 5 }).signSaysBack).toBe(false)
    expect(buildPlan({ ...ask, outage: { ...outage, promised: null }, needInMin: 5 }).signSaysBack).toBeNull()
  })

  it('gives no answer on stale data', () => {
    const p = buildPlan({ ...ask, checkedAt: null, needInMin: 60 })
    expect(p.band).toBeNull()
    expect(p.block?.kind).toBe('stale')
  })

  it('never says to rely on planned work, whatever the schedule claims', () => {
    for (const reason of ['Planned Work', 'Capital Replacement']) {
      const p = buildPlan({ ...ask, outage: { ...outage, reason }, needInMin: 1440 })
      expect(p.band).toBe('maybe')
      expect(p.look.odds).toBeNull()
    }
  })

  it('gives no odds for a lift out longer than any on record', () => {
    const p = buildPlan({ ...ask, outage: { ...outage, since: '2024-10-28T10:26:00Z' }, needInMin: 360 })
    expect(p.band).toBeNull()
    expect(p.block?.kind).toBe('too_little_data')
  })
})

describe('look: the two times beside the sign', () => {
  it('gives the even-chance time and the time to rely on', () => {
    const l = look({ outage, odds, baseline: null, now })
    expect(l.half?.toISOString()).toBe('2027-01-05T19:10:00.000Z')
    expect(l.most?.toISOString()).toBe('2027-01-06T04:30:00.000Z')
  })
})
