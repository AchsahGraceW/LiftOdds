// Step-free route engine (build plan Phase 4, Level B).
//
// The map is a graph. Points are places: "<complex>:street", "<complex>:mezzanine" and GTFS
// platforms like "A15S". Links are ways to move between them:
//   ride  train between consecutive platforms, timetable median          no lift
//   wait  boarding a route at a platform: half the median headway        no lift
//   lift  between two levels, LIFT_MINUTES (our assumption)              that lift's ID
//   xfer  GTFS transfer between platforms (same complex, step-free only if a lift links them)
// Dijkstra finds the shortest trip. A broken lift's links are skipped. Run once with the lift
// allowed and once without: the difference is the extra time.

export const LIFT_MINUTES = 2

export type Period = 'weekday_day' | 'weekday_evening' | 'weekend_day'

export interface LiftRow {
  id: string
  c: string // complex
  s: string // station name
  a: string | null // from level
  b: string | null // to level
  p?: string[] // GTFS platforms it reaches
  pu?: 1 // platform side not matched
  u?: 1 // levels unparsed
}

export interface RoutesFile {
  edges: [string, string, string, number][] // from platform, to platform, route, minutes
  headways: Record<string, Partial<Record<Period, number>>> // "A15S|A" -> minutes
  names: Record<string, string>
  parent: Record<string, string>
}

interface Link {
  to: string
  min: number
  kind: 'ride' | 'board' | 'alight' | 'lift'
  route?: string
  lift?: string
}

export interface Leg {
  from: string
  to: string
  min: number
  kind: Link['kind']
  route?: string
  lift?: string
}

export interface RouteResult {
  minutes: number
  legs: Leg[]
}

export class StepFreeGraph {
  private links = new Map<string, Link[]>()
  /** Lifts left out because their levels or platform side could not be matched. */
  readonly skippedLifts: string[] = []

  constructor(lifts: LiftRow[], routes: RoutesFile, period: Period = 'weekday_day') {
    // Trains. A rider on platform P boards route R (pay the wait), rides, then alights.
    // Riding nodes are "P|R" so changing route always costs a new wait.
    const boarded = new Set<string>()
    for (const [a, b, route, min] of routes.edges) {
      this.add(`${a}|${route}`, { to: `${b}|${route}`, min, kind: 'ride', route })
      for (const p of [a, b]) {
        if (boarded.has(`${p}|${route}`)) continue
        boarded.add(`${p}|${route}`)
        const head = routes.headways[`${p}|${route}`]?.[period]
        if (head !== undefined) this.add(p, { to: `${p}|${route}`, min: head / 2, kind: 'board', route })
        this.add(`${p}|${route}`, { to: p, min: 0, kind: 'alight', route })
      }
    }
    // Lifts. Only lifts with two known ends and a matched platform side are used.
    for (const l of lifts) {
      const ends = [l.a, l.b].map((lvl) => (lvl ? this.nodesFor(l, lvl) : []))
      if (l.u || l.pu || ends[0].length === 0 || ends[1].length === 0) {
        this.skippedLifts.push(l.id)
        continue
      }
      for (const x of ends[0])
        for (const y of ends[1]) {
          this.add(x, { to: y, min: LIFT_MINUTES, kind: 'lift', lift: l.id })
          this.add(y, { to: x, min: LIFT_MINUTES, kind: 'lift', lift: l.id })
        }
    }
  }

  /** Level name -> graph node IDs. Non-platform levels are per complex. */
  private nodesFor(l: LiftRow, level: string): string[] {
    if (level.startsWith('platform')) return l.p ?? []
    return [`${l.c}:${level.split(':')[0]}`]
  }

  private add(from: string, link: Link) {
    const list = this.links.get(from)
    if (list) list.push(link)
    else this.links.set(from, [link])
  }

  /** Shortest step-free trip. `broken` lifts are skipped. null = no step-free route found. */
  shortest(from: string, to: string, broken: ReadonlySet<string> = new Set()): RouteResult | null {
    const dist = new Map<string, number>([[from, 0]])
    const prev = new Map<string, { node: string; link: Link }>()
    const heap = new MinHeap()
    heap.push(0, from)
    const done = new Set<string>()
    while (heap.size) {
      const [d, node] = heap.pop()!
      if (done.has(node)) continue
      done.add(node)
      if (node === to) break
      for (const link of this.links.get(node) ?? []) {
        if (link.lift && broken.has(link.lift)) continue
        const nd = d + link.min
        if (nd < (dist.get(link.to) ?? Infinity)) {
          dist.set(link.to, nd)
          prev.set(link.to, { node, link })
          heap.push(nd, link.to)
        }
      }
    }
    if (!dist.has(to)) return null
    const legs: Leg[] = []
    for (let n = to; n !== from; ) {
      const p = prev.get(n)!
      legs.unshift({ from: p.node, to: n, min: p.link.min, kind: p.link.kind, route: p.link.route, lift: p.link.lift })
      n = p.node
    }
    return { minutes: Math.round(dist.get(to)! * 10) / 10, legs }
  }

  /** Extra minutes the trip costs without `lift`. null when no step-free route exists without it. */
  extraMinutes(from: string, to: string, lift: string, alsoBroken: ReadonlySet<string> = new Set()) {
    const normal = this.shortest(from, to, alsoBroken)
    const without = this.shortest(from, to, new Set([...alsoBroken, lift]))
    if (!normal) return { normal: null, without, extra: null }
    if (!without) return { normal, without: null, extra: null }
    return { normal, without, extra: Math.round((without.minutes - normal.minutes) * 10) / 10 }
  }

  hasNode(n: string) {
    return this.links.has(n)
  }
}

class MinHeap {
  private a: [number, string][] = []
  get size() {
    return this.a.length
  }
  push(k: number, v: string) {
    const a = this.a
    a.push([k, v])
    let i = a.length - 1
    while (i > 0) {
      const p = (i - 1) >> 1
      if (a[p][0] <= a[i][0]) break
      ;[a[p], a[i]] = [a[i], a[p]]
      i = p
    }
  }
  pop(): [number, string] | undefined {
    const a = this.a
    if (!a.length) return undefined
    const top = a[0]
    const last = a.pop()!
    if (a.length) {
      a[0] = last
      let i = 0
      for (;;) {
        const l = 2 * i + 1
        const r = l + 1
        let m = i
        if (l < a.length && a[l][0] < a[m][0]) m = l
        if (r < a.length && a[r][0] < a[m][0]) m = r
        if (m === i) break
        ;[a[m], a[i]] = [a[i], a[m]]
        i = m
      }
    }
    return top
  }
}
