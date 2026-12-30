import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { type LiftRow, type RoutesFile, StepFreeGraph } from './routes'

// A small made-up network that has every case the plan asks for.
//
//   Line X (stations X1..X3, platforms N/S), line Y (Y1..Y2) crossing at complex "C2" (X2 + Y1).
//   Each station has street <-> mezzanine and mezzanine <-> platform lifts.
//   Station X3 has only one lift and no other way out.
const routes: RoutesFile = {
  edges: [
    ['X1S', 'X2S', 'X', 3], ['X2S', 'X3S', 'X', 3],
    ['X3N', 'X2N', 'X', 3], ['X2N', 'X1N', 'X', 3],
    ['Y1S', 'Y2S', 'Y', 4], ['Y2N', 'Y1N', 'Y', 4],
  ],
  headways: Object.fromEntries(
    ['X1S', 'X2S', 'X3S', 'X3N', 'X2N', 'X1N'].map((p) => [`${p}|X`, { weekday_day: 6 }])
      .concat(['Y1S', 'Y2S', 'Y2N', 'Y1N'].map((p) => [`${p}|Y`, { weekday_day: 8 }])),
  ),
  names: {},
  parent: {},
}

const lifts: LiftRow[] = [
  { id: 'L1a', c: 'C1', s: 'X1', a: 'street', b: 'mezzanine' },
  { id: 'L1b', c: 'C1', s: 'X1', a: 'mezzanine', b: 'platform:both', p: ['X1N', 'X1S'] },
  { id: 'L2a', c: 'C2', s: 'X2', a: 'street', b: 'mezzanine' },
  { id: 'L2b', c: 'C2', s: 'X2', a: 'mezzanine', b: 'platform:both', p: ['X2N', 'X2S'] },
  { id: 'L2c', c: 'C2', s: 'Y1', a: 'mezzanine', b: 'platform:both', p: ['Y1N', 'Y1S'] },
  // X3: one lift from street straight to the southbound platform only.
  { id: 'L3', c: 'C3', s: 'X3', a: 'street', b: 'platform:downtown', p: ['X3S'] },
  { id: 'L4a', c: 'C4', s: 'Y2', a: 'street', b: 'mezzanine' },
  { id: 'L4b', c: 'C4', s: 'Y2', a: 'mezzanine', b: 'platform:both', p: ['Y2N', 'Y2S'] },
  // Unmatched side: must be skipped, never routed through.
  { id: 'LBAD', c: 'C4', s: 'Y2', a: 'street', b: 'platform:queens-bound', p: ['Y2N', 'Y2S'], pu: 1 },
]

describe('StepFreeGraph', () => {
  const g = new StepFreeGraph(lifts, routes)

  it('finds a step-free trip with a transfer', () => {
    const r = g.shortest('C1:street', 'C4:street')!
    expect(r).not.toBeNull()
    // lift, lift, wait 3, ride 3, alight, lift (X2 platform->mezz), lift (mezz->Y1), wait 4, ride 4, alight, lift, lift
    expect(r.legs.filter((l) => l.kind === 'lift').map((l) => l.lift)).toEqual(['L1a', 'L1b', 'L2b', 'L2c', 'L4b', 'L4a'])
    expect(r.minutes).toBe(2 * 6 + 3 + 3 + 4 + 4)
  })

  it('never uses a broken lift, for every lift on the route', () => {
    const base = g.shortest('C1:street', 'C4:street')!
    for (const leg of base.legs.filter((l) => l.lift)) {
      const r = g.shortest('C1:street', 'C4:street', new Set([leg.lift!]))
      if (r) expect(r.legs.some((l) => l.lift === leg.lift)).toBe(false)
    }
  })

  it('says no step-free route instead of inventing one', () => {
    // The only lift at X3 is broken.
    expect(g.shortest('C1:street', 'C3:street', new Set(['L3']))).toBeNull()
    const e = g.extraMinutes('C1:street', 'C3:street', 'L3')
    expect(e.without).toBeNull()
    expect(e.extra).toBeNull()
  })

  it('respects a station accessible in only one direction', () => {
    // X3's lift reaches only X3S. Leaving X3 northbound needs X3N, which no lift reaches.
    expect(g.shortest('C3:street', 'C1:street')).toBeNull()
    expect(g.shortest('C1:street', 'C3:street')).not.toBeNull()
  })

  it('skips lifts whose platform side was not matched', () => {
    expect(g.skippedLifts).toContain('LBAD')
  })

  it('extra time = without minus with', () => {
    const e = g.extraMinutes('C1:street', 'C4:street', 'L2c')
    expect(e.normal).not.toBeNull()
    // Without L2c there is no step-free way onto line Y here, so no route.
    expect(e.extra).toBeNull()
  })
})

describe('real MTA data', () => {
  const dataDir = resolve(process.cwd(), 'public/data')
  const stations = JSON.parse(readFileSync(resolve(dataDir, 'stations.json'), 'utf8')) as { lifts: LiftRow[] }
  const real = JSON.parse(readFileSync(resolve(dataDir, 'routes.json'), 'utf8')) as RoutesFile
  const g = new StepFreeGraph(stations.lifts, real)
  const complexOf = (id: string) => stations.lifts.find((l) => l.id === id)!.c

  it('routes between two fully accessible stations on the A line', () => {
    // 125 St (EL143/EL144) to 59 St-Columbus Circle
    const from = `${complexOf('EL143')}:mezzanine`
    const to = `${complexOf('EL622')}:mezzanine`
    const r = g.shortest(from, to)
    expect(r).not.toBeNull()
    expect(r!.minutes).toBeGreaterThan(5)
    expect(r!.minutes).toBeLessThan(40)
  })

  it('a broken lift on the real route is never used afterwards', () => {
    const from = `${complexOf('EL143')}:mezzanine`
    const to = `${complexOf('EL622')}:mezzanine`
    const base = g.shortest(from, to)!
    for (const lift of base.legs.filter((l) => l.lift).map((l) => l.lift!)) {
      const r = g.shortest(from, to, new Set([lift]))
      if (r) expect(r.legs.some((l) => l.lift === lift)).toBe(false)
    }
  })
})
