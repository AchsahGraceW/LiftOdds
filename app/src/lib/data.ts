// Loading the public data files. Everything the main answer needs is a static JSON file:
// no database, no server. Files come from VITE_DATA_URL (the CloudFront URL of the recorder's
// public/ folder) and fall back to the copies bundled at /data/.

export interface LiftRow {
  id: string
  c: string
  s: string
  l: string[]
  a: string | null
  b: string | null
  t: string
  u?: 1
  x?: 1
  h?: [number, number, number | null] // last 12 months: breakdowns, entrapments, availability
  p?: string[]
  pu?: 1
}

export interface StationsFile {
  meta: { history_window: [string, string]; lift_count: number }
  lifts: LiftRow[]
}

export interface LiveOutage {
  lift: string
  station: string
  lines: string
  serving: string
  reason: string
  since: string | null
  promised: string | null
}

export interface LiveFile {
  checked_at: string
  out_now: LiveOutage[]
  planned: LiveOutage[]
}

export interface StatusFile {
  at: string
  ok: boolean
  error_kind?: string | null
}

export interface OddsGroup {
  label: string
  n: number
  curve?: [number, number][]
}

export interface OddsFile {
  model_version: string
  built_at: string
  group_min: number
  counts: { outages: number; usable: number; finished: number; still_open: number }
  promises: { n: number; back_by_first_promise: number; share: number | null; median_first_error_min: number | null }
  groups: Record<string, OddsGroup>
  recording?: { hours?: number; good: number; failed: number; first?: string; last?: string }
}

const REMOTE = (import.meta.env.VITE_DATA_URL as string | undefined)?.replace(/\/$/, '')
const LOCAL = '/data'
const CACHE_PREFIX = 'liftodds:'

async function getJson<T>(name: string, opts: { remote?: boolean; cacheKey?: string } = {}): Promise<T> {
  const bases = opts.remote && REMOTE ? [REMOTE, LOCAL] : [LOCAL]
  let lastErr: unknown
  for (const base of bases) {
    try {
      const r = await fetch(`${base}/${name}`, { cache: 'no-cache' })
      if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`)
      // A missing file on a static host can come back as the site's index.html with status 200.
      // Treat anything that is not JSON as missing, never as data.
      const text = await r.text()
      if (!/^\s*[[{]/.test(text)) throw new Error(`${name}: not JSON`)
      const data = JSON.parse(text) as T
      if (opts.cacheKey) saveCache(opts.cacheKey, data)
      return data
    } catch (e) {
      lastErr = e
    }
  }
  if (opts.cacheKey) {
    const cached = loadCache<T>(opts.cacheKey)
    if (cached) return cached
  }
  throw lastErr
}

export function saveCache(key: string, data: unknown) {
  try {
    localStorage.setItem(CACHE_PREFIX + key, JSON.stringify({ savedAt: Date.now(), data }))
  } catch {
    // private mode or full storage: the app still works, only offline reuse is lost
  }
}

export function loadCache<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key)
    return raw ? (JSON.parse(raw).data as T) : null
  } catch {
    return null
  }
}

export const loadStations = () => getJson<StationsFile>('stations.json', { cacheKey: 'stations' })
export const loadAlternatives = () => getJson<Record<string, Record<string, string>>>('alternatives.json')
export const loadLive = () => getJson<LiveFile>('live.json', { remote: true, cacheKey: 'live' })
export const loadStatus = () => getJson<StatusFile>('status.json', { remote: true })
export const loadOdds = () => getJson<OddsFile>('odds.json', { remote: true, cacheKey: 'odds' })

export interface ScorecardFile {
  model_version: string
  built_at: string
  n: number
  methods: Partial<Record<'sign' | 'overall' | 'liftodds', { n: number; brier: number }>>
  calibration: { bin: string; n: number; said: number; happened: number }[]
  beats_baselines: boolean
  recording?: { hours?: number; good: number; failed: number; failed_kinds?: Record<string, number> }
  excluded?: { planned_work: number; end_uncertain: number }
  last20: { id: string; made_at: string; horizon: string; said: number | null; sign: number | null; happened: boolean }[]
}

export interface HistoryRecord {
  id: string
  lift: string
  reason: string
  start: string
  returned_at: string | null
  minutes: number
  ended: boolean
  end_certain: boolean
  seen_from_start: boolean
  promises: [string, string | null][]
  first_error_min?: number
  last_error_min?: number
  changes?: number
}

export const loadScorecard = () => getJson<ScorecardFile>('scorecard.json', { remote: true, cacheKey: 'scorecard' })
export const loadHistory = () => getJson<{ built_at: string; outages: HistoryRecord[] }>('history.json', { remote: true, cacheKey: 'history' })

// ---------- Plain-language labels ----------

export function levelLabel(level: string | null): string {
  if (!level) return 'unknown level'
  const [kind, dir] = level.split(':')
  if (kind === 'platform') {
    if (!dir) return 'platform'
    if (dir === 'both') return 'platforms (both directions)'
    return `${dir.replace(/\b\w/g, (c) => c.toUpperCase())} platform`
  }
  return kind.charAt(0).toUpperCase() + kind.slice(1)
}

export function liftLabel(l: LiftRow): string {
  if (l.u || !l.a || !l.b) return l.t
  return `${levelLabel(l.a)} to ${levelLabel(l.b)}`
}

export function promiseBucket(hours: number | null): string | null {
  if (hours === null) return null
  if (hours < 2) return 'under 2 h'
  if (hours < 8) return '2 to 8 h'
  if (hours < 24) return '8 to 24 h'
  return 'over 24 h'
}

/** Pick the narrowest odds group with a curve: reason + promised length, then reason, then all. */
export function pickGroup(odds: OddsFile, reason: string, bucket: string | null): { group: OddsGroup | null; widened: boolean } {
  const keys = [bucket ? `${reason}|${bucket}` : null, reason, 'all'].filter(Boolean) as string[]
  for (let i = 0; i < keys.length; i++) {
    const g = odds.groups[keys[i]]
    if (g?.curve) return { group: g, widened: i > 0 }
  }
  return { group: null, widened: false }
}
