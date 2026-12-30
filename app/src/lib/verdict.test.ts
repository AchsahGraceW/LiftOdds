import { describe, expect, it } from 'vitest'
import type { LiveOutage, OddsFile } from './data'
import { buildVerdict } from './verdict'

const now = new Date('2027-01-05T19:00:00Z') // 2 PM New York
const outage: LiveOutage = {
  lift: 'EL143', station: '125 St', lines: 'A/C/B/D', serving: '', reason: 'Repair',
  since: '2027-01-05T18:30:00Z', promised: '2027-01-05T19:30:00Z', // out 30 min, promised 1 h total
}
// 40 similar repairs: 70% done within 10 more minutes of the 30 already elapsed.
const odds: OddsFile = {
  model_version: 'km-v1', built_at: now.toISOString(), group_min: 10,
  counts: { outages: 40, usable: 40, finished: 40, still_open: 0 },
  promises: { n: 40, back_by_first_promise: 20, share: 0.5, median_first_error_min: 0 },
  groups: {
    'Repair|under 2 h': { label: 'Repair, promised under 2 h', n: 40, curve: [[0, 1], [30, 1], [40, 0.3], [120, 0.3], [600, 0]] },
  },
}

describe('buildVerdict', () => {
  it('gives WAIT with a leave-by time when odds and reroute are known', () => {
    const v = buildVerdict({ outage, odds, checkedAt: new Date(now.getTime() - 40000), now, rerouteMin: 25 })
    expect(v.decision?.say).toBe('WAIT')
    expect(v.head).toBe('WAIT, but only until 2:10 PM')
    expect(v.body).toContain('28 of 40')
  })

  it('gives no verdict on stale data', () => {
    const v = buildVerdict({ outage, odds, checkedAt: new Date(now.getTime() - 12 * 60000), now, rerouteMin: 25 })
    expect(v.decision).toBeNull()
    expect(v.block?.kind).toBe('stale')
  })

  it('falls back to the MTA promise when there are no odds', () => {
    const v = buildVerdict({ outage, odds: null, checkedAt: now, now, rerouteMin: 25 })
    expect(v.decision).toBeNull()
    expect(v.oddsNote).toContain('MTA promise only')
  })

  it('says GO for planned work lasting hours', () => {
    const v = buildVerdict({ outage: { ...outage, reason: 'Planned Work', promised: '2027-01-06T19:00:00Z' }, odds, checkedAt: now, now, rerouteMin: 25 })
    expect(v.decision?.say).toBe('GO')
    expect(v.block?.kind).toBe('planned_work')
  })

  it('never offers WAIT when there is no other route', () => {
    const v = buildVerdict({ outage, odds, checkedAt: now, now, rerouteMin: 25, noOtherRoute: true })
    expect(v.decision).toBeNull()
    expect(v.block?.kind).toBe('no_other_route')
  })

  it('waits for the rider to say the other-route time', () => {
    const v = buildVerdict({ outage, odds, checkedAt: now, now, rerouteMin: null })
    expect(v.decision).toBeNull()
    expect(v.block).toBeNull()
  })
})
