// The odds, in the browser. The same method as jobs/model.py, which explains it in full:
// find the 50 most similar past outages that had ALSO lasted this long (same reason, closest
// promised length) and see how many were back within the next N minutes.
// tests/fixtures/model_cases.json checks that both versions give the same answers.

/** [reason, promised minutes, minutes it lasted, ended 1/0, outage id], oldest outage first. */
export type Row = [string, number | null, number, 0 | 1, string]

export const SIMILAR = 50
export const MIN_SIMILAR = 10
export const SHRINK_WEIGHT = 10
export const OWN_MIN = 50
/** Scheduled jobs follow a timetable, not a repair, so they get no odds. */
export const PLANNED_REASONS = new Set(['Planned Work', 'Capital Replacement'])

export type Source = 'recording' | 'baseline_2018'

export interface Odds {
  n: number
  /** True when fewer than 10 past outages had the same reason, so all reasons were used. */
  widened: boolean
  /** Chance it is back within this many minutes from now. */
  chance: (minutes: number) => number
  /** How many of the n similar outages were back within this many minutes. */
  back: (minutes: number) => number
  /** Minutes from now until the chance reaches p, or null if it never does. */
  timeFor: (p: number) => number | null
}

/** Kaplan-Meier: outages still open count as "still out" for as long as they were watched. */
function kaplanMeier(rows: Row[], elapsed: number): { times: number[]; still: number[] } {
  const pairs = rows.map((r) => [r[2] - elapsed, r[3]] as const).sort((a, b) => a[0] - b[0])
  const times: number[] = []
  const still: number[] = []
  let atRisk = pairs.length
  let s = 1
  for (let i = 0; i < pairs.length; ) {
    const t = pairs[i][0]
    let events = 0
    let removed = 0
    for (; i < pairs.length && pairs[i][0] === t; i++) {
      events += pairs[i][1]
      removed++
    }
    if (events) {
      s *= 1 - events / atRisk
      times.push(t)
      still.push(s)
    }
    atRisk -= removed
  }
  return { times, still }
}

function stillAt(km: { times: number[]; still: number[] }, t: number): number {
  let lo = 0
  let hi = km.times.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (km.times[mid] <= t) lo = mid + 1
    else hi = mid
  }
  return lo ? km.still[lo - 1] : 1
}

const ratio = (a: number, b: number) => {
  const x = Math.max(a, 1)
  const y = Math.max(b, 1)
  return x > y ? x / y : y / x
}

/** Odds for a lift that has been out `elapsed` minutes. null = too few similar outages: give none. */
export function odds(rows: Row[], reason: string, promised: number | null, elapsed: number): Odds | null {
  const pool = rows.filter((r) => r[2] > elapsed)
  const same = pool.filter((r) => r[0] === reason)
  const widened = same.length < MIN_SIMILAR
  let chosen = widened ? pool : same
  if (chosen.length < MIN_SIMILAR) return null
  if (promised !== null) {
    // Closest promised length first; among equals, the most recent. sort() is stable.
    const withPromise = chosen.filter((r) => r[1] !== null).reverse()
    chosen = (withPromise.length ? withPromise : [...chosen])
      .sort((a, b) => ratio(a[1] ?? 1, promised) - ratio(b[1] ?? 1, promised))
      .slice(0, SIMILAR)
    if (chosen.length < MIN_SIMILAR) return null
  } else {
    chosen = chosen.slice(-SIMILAR)
  }
  const n = chosen.length
  const near = kaplanMeier(chosen, elapsed)
  const everyone = kaplanMeier(pool, elapsed)
  const chance = (m: number) => 1 - (n * stillAt(near, m) + SHRINK_WEIGHT * stillAt(everyone, m)) / (n + SHRINK_WEIGHT)
  return {
    n,
    widened,
    chance,
    back: (m) => chosen.filter((r) => r[3] && r[2] - elapsed <= m).length,
    timeFor: (p) => [...near.times, ...everyone.times].sort((a, b) => a - b).find((t) => chance(t) >= p - 1e-9) ?? null,
  }
}

/** Our own recording once it has enough outages like this one, the 2018 recording until then. */
export function pickSource(own: Row[], baseline: Row[], reason: string, elapsed: number): { source: Source; rows: Row[] } {
  const enough = own.filter((r) => r[0] === reason && r[2] > elapsed).length >= OWN_MIN
  return enough ? { source: 'recording', rows: own } : { source: 'baseline_2018', rows: baseline }
}

/** "EL107@20180420T1330Z" -> when that outage began. */
export function startOf(id: string): Date {
  const m = /@(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)Z$/.exec(id)
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])) : new Date(NaN)
}

/** The outages that had begun by `at`, exactly as they looked then: an unfinished one is still open.
 *  Used by the replay, so an old outage is never answered with knowledge from its future. */
export function knownAt(rows: Row[], at: Date): Row[] {
  const out: Row[] = []
  for (const r of rows) {
    const age = (at.getTime() - startOf(r[4]).getTime()) / 60000
    if (!(age > 0)) continue
    out.push(r[2] <= age ? r : [r[0], r[1], Math.round(age), 0, r[4]])
  }
  return out
}
