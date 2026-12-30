// Wait-or-go decision (build plan Phase 5). Runs in the browser with no server.
//
// For each choice "wait w minutes, then leave if still broken", the average time lost is
//   minutes spent waiting + P(still broken at w) x extra minutes on the other route.
// Pick the smallest. If waiting saves less than CLOSE_CALL_MIN, say CLOSE CALL.

export const CLOSE_CALL_MIN = 5
export const MAX_WAIT_MIN = 60
export const STALE_AFTER_MIN = 10
export const LATE_NIGHT_HOUR = 23 // New York local time

export type Say = 'GO' | 'WAIT' | 'CLOSE CALL'

export interface Decision {
  say: Say
  wait: number // minutes to wait before leaving (0 = leave now)
  cost: number // average minutes lost with the best plan
  saved: number // minutes saved compared with leaving now
}

/** curve[m] = chance the lift is STILL out m minutes from now (curve[0] = 1). */
export function decide(curve: number[], rerouteMin: number, closeCall = CLOSE_CALL_MIN): Decision {
  let best = { wait: 0, cost: rerouteMin }
  let waited = 0
  const last = Math.min(curve.length - 1, MAX_WAIT_MIN)
  for (let w = 1; w <= last; w++) {
    waited += (curve[w - 1] + curve[w]) / 2 // average minutes spent waiting
    const cost = waited + curve[w] * rerouteMin // still broken? then reroute anyway
    if (cost < best.cost - 1e-9) best = { wait: w, cost }
  }
  const saved = rerouteMin - best.cost
  if (best.wait === 0) return { say: 'GO', ...best, saved: 0 }
  return { say: saved < closeCall ? 'CLOSE CALL' : 'WAIT', ...best, saved }
}

// ---------- Safety rules that override the maths ----------

export type Block =
  | { kind: 'stale'; ageMin: number }
  | { kind: 'too_little_data'; note: string }
  | { kind: 'planned_work'; until: string | null }
  | { kind: 'no_other_route' }

export interface Inputs {
  checkedAt: Date | null // time of the last good check of the MTA feed
  now: Date
  curve: number[] | null // null = no odds (too few similar outages)
  oddsNote?: string | null
  rerouteMin: number | null // null = the rider has not said, or no step-free route exists
  noOtherRoute?: boolean
  plannedWork?: { until: string | null; hoursLeft: number | null } | null
}

export interface Answer {
  decision: Decision | null
  block: Block | null
  lateNight: boolean
}

export function nyHour(d: Date): number {
  return Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: 'America/New_York' }).format(d))
}

export function answer(x: Inputs): Answer {
  const lateNight = nyHour(x.now) >= LATE_NIGHT_HOUR || nyHour(x.now) < 5
  const ageMin = x.checkedAt ? (x.now.getTime() - x.checkedAt.getTime()) / 60000 : Infinity
  if (!(ageMin <= STALE_AFTER_MIN)) return { decision: null, block: { kind: 'stale', ageMin }, lateNight }
  if (x.noOtherRoute) return { decision: null, block: { kind: 'no_other_route' }, lateNight }
  if (x.plannedWork && (x.plannedWork.hoursLeft === null || x.plannedWork.hoursLeft >= 2)) {
    // Scheduled to last hours: GO, and show the schedule.
    return {
      decision: { say: 'GO', wait: 0, cost: x.rerouteMin ?? 0, saved: 0 },
      block: { kind: 'planned_work', until: x.plannedWork.until },
      lateNight,
    }
  }
  if (!x.curve) return { decision: null, block: { kind: 'too_little_data', note: x.oddsNote ?? '' }, lateNight }
  if (x.rerouteMin === null) return { decision: null, block: null, lateNight }
  return { decision: decide(x.curve, x.rerouteMin), block: null, lateNight }
}

// ---------- Words on the screen (hand-written, no LLM) ----------

export interface Evidence {
  backWithinWait: number // similar outages back within the suggested wait
  backWithinReroute: number // similar outages back within the reroute time
  n: number // similar outages
}

function clock(d: Date): string {
  return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' }).format(d)
}

export function sentence(d: Decision, rerouteMin: number, ev: Evidence, now: Date): { head: string; body: string } {
  const r = Math.round(rerouteMin)
  if (d.say === 'GO') {
    return {
      head: 'GO',
      body: `Take the other way. It adds about ${r} minutes. Only ${ev.backWithinReroute} of ${ev.n} similar repairs finished that quickly.`,
    }
  }
  const leaveBy = clock(new Date(now.getTime() + d.wait * 60000))
  if (d.say === 'WAIT') {
    return {
      head: `WAIT, but only until ${leaveBy}`,
      body: `${ev.backWithinWait} of ${ev.n} similar repairs were done in ${d.wait} minutes. If it is not back by then, go.`,
    }
  }
  return {
    head: 'CLOSE CALL',
    body: `Waiting and leaving cost about the same. Go if you must be on time. If you wait, leave by ${leaveBy}.`,
  }
}

/** Build a still-out curve (one value per minute, curve[0] = 1) from a coarse KM step function,
 *  conditioned on the lift having been out `elapsedMin` already. */
export function curveFrom(steps: [number, number][], elapsedMin: number, minutes = MAX_WAIT_MIN): number[] | null {
  const S = (t: number) => {
    let s = 1
    for (const [ti, si] of steps) {
      if (ti <= t) s = si
      else break
    }
    return s
  }
  const se = S(elapsedMin)
  if (se <= 0) return null
  const out: number[] = []
  for (let m = 0; m <= minutes; m++) out.push(S(elapsedMin + m) / se)
  return out
}
