// Loading the public data files. Everything the main answer needs is a static JSON file:
// no database, no server. Files come from VITE_DATA_URL (the CloudFront URL of the recorder's
// public/ folder) and fall back to the copies bundled at /data/.
import type { Row } from './model'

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

export interface OddsFile {
  model_version: string
  built_at: string
  counts: { outages: number; usable: number; finished: number; still_open: number }
  promises: { n: number; back_by_first_promise: number; share: number | null; median_first_error_min: number | null }
  /** Our own recording, one row per unplanned outage: what the model learns from. */
  rows: Row[]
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

// ---------- The evidence: bundled with the app, rebuilt by the scripts named here ----------

/** scripts/build_baseline.py: 2018 outages with their promises and real returns (CC BY 4.0). */
export interface BaselineFile {
  recording: [string, string]
  rows: Row[]
}

type Method = 'liftodds' | 'sign'
type Score = { score: number; range95: [number, number] }

/** scripts/backtest.py: how the model did on later outages it had never seen. */
export interface BacktestFile {
  learned_from: { outages: number; until: string }
  tested_on: { outages: number; from: string; to: string; riders: number; answered: number; checks: number }
  brier: Record<'liftodds' | 'overall' | 'sign' | 'beats_overall_by', Score>
  by_horizon: Record<string, {
    n: number
    back: number
    wrong: Record<Method | 'overall', number>
    rely: Record<Method, { said: number; right: number }>
  }>
  calibration: { bin: string; n: number; said: number; happened: number }[]
  trips: { reroute: number; liftodds: number; sign: number; leave: number; stay: number; perfect: number; said: Record<string, number> }[]
  promise: { n: number; back_by_promise: number; median_error_min: number; off_by_over_1h: number; over_1h_early: number; over_1h_late: number }
  typical_miss_min: Record<Method, number>
}

interface Period {
  from: string
  to: string
  lifts: number
  outages: number
  breakdowns: number
  times_people_trapped: number
  hours_out_per_outage: number
}

/** scripts/then_and_now.py: the MTA's own monthly totals, 2018 against the last 12 months. */
export interface ImpactFile {
  then: Period
  now: Period
}

/** scripts/build_places.py: each station's location and its lifts' last 24 months. */
export interface PlacesFile {
  meta: { months: [string, string]; fetched_at: string }
  /** n lifts with a record, b breakdowns and o lift hours out per month, t people trapped in 12 months. */
  stations: Record<string, { ll: [number, number]; ada: number; n?: number; b?: number[]; o?: number[]; t?: number }>
}

/** scripts/build_network.py: our own map, drawn from station coordinates and open shoreline data. */
export interface NetworkFile {
  size: [number, number]
  /** Complex ID, name, x, y, step-free (0 no, 1 yes, 2 one direction), borough, 1 if our lift map has its lifts. */
  stations: [string, string, number, number, 0 | 1 | 2, string, 1?][]
  tracks: string
  land: string
}

// ---------- Other cities ----------

/** jobs/world.py: one lift that is out in another city. */
export interface CityOutage {
  lift: string
  station: string
  where?: string
  since?: string
  /** Out since at least this time: the city's list gives no start, so this is when we first saw it. */
  seen?: string
  /** What riders are told: a day or time, or else only a rough period such as "spring 2027". */
  promised?: string
  about?: string
  planned?: boolean
  odds?: { n: number; back: number[]; half: number | null } | null
  /** The step-free way round the operator suggests, in its own words. */
  way?: string
  /** The lifts that way round needs: [["904"], ["998", "999"]] is "904, and then 998 or 999". */
  via?: string[][]
}

/** Our first odds for each outage, saved before its ending was known and marked a day later. */
export interface CityScore {
  outages: number
  waiting: number
  /** Forecasts we could not mark, because our recorder was not watching. */
  lost: number
  /** Added up over all marked outages, one number for each horizon. */
  said: number[]
  happened: number[]
  sure: { said: number; right: number }
  /** `lasted` is in minutes from the forecast, or null when the lift was still out a day later. */
  latest: { lift: string; station: string; at: string; back: number[]; lasted: number | null }[]
}

export interface City {
  id: string
  name: string
  country: string
  tz: string
  checked_at: string
  ok: boolean
  lifts: number | null
  outages: CityOutage[]
  /** Finished outages we have recorded there ourselves, and what its odds learn from. */
  recorded: number
  began?: string
  basis: 'history' | 'recording' | null
  score?: CityScore
}

export interface CitiesFile {
  checked_at: string
  /** Minutes from now that each chance in `odds.back` is for. */
  horizons: number[]
  /** Finished outages a city needs before it gets odds from our own recording. */
  needs: number
  cities: City[]
}

/** scripts/build_cities.py: Boston's outages since 2019, and our odds tested on all of 2026. */
export interface BostonFile {
  data_to: string
  years: Record<string, { outages: number; told: number; half_back_min: number; nine_in_ten_back_min: number; over_a_day: number }>
  by_hour: { from: number; n: number; half_back_min: number }[]
  test_2026: {
    outages: number
    riders: number
    answered: number
    checks: number
    calibration: { bin: string; n: number; said: number; happened: number }[]
    out_over_12h: { within_min: number; n: number; said: number; happened: number }[]
    sure: { said: number; right: number }
  }
  /** How often the way round that riders were given needed a lift that was out as well. */
  ways_2026: { closures: number; needed_another_lift: number; that_lift_was_out: number; hours: number }
  /** Each lift's sudden outages in 2026: how many, and the minutes until half of them were back. */
  lifts_2026: Record<string, [number, number]>
  most_2026: { lift: string; station: string; where: string; times: number }[]
  top_tenth_share: number
}

export const loadCities = () => getJson<CitiesFile>('cities.json', { remote: true, cacheKey: 'cities' })
export const loadBoston = () => getJson<BostonFile>('boston.json')
export const loadNetwork = () => getJson<NetworkFile>('network.json')
export const loadPlaces = () => getJson<PlacesFile>('places.json')
export const loadBaseline = () => getJson<BaselineFile>('baseline.json')
export const loadBacktest = () => getJson<BacktestFile>('backtest.json')
export const loadImpact = () => getJson<ImpactFile>('impact.json')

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
