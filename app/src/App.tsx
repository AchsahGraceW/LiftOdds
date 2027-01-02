import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import './App.css'
import {
  type LiftRow, type LiveFile, type LiveOutage, type OddsFile, type StationsFile,
  levelLabel, liftLabel, loadAlternatives, loadBaseline, loadLive, loadOdds, loadStations, saveCache, loadCache,
} from './lib/data'
import { EMERGENCY } from './lib/cities'
import { STALE_AFTER_MIN } from './lib/decide'
import { type Row, type Source, knownAt, startOf } from './lib/model'
import { focusPage, go, listen } from './lib/nav'
import { stationsOf } from './lib/places'
import { useSaved } from './lib/saved'
import { duration, nyDateTime, nyWhen } from './lib/time'
import { type Look, RELY_AT, buildPlan, buildVerdict, look } from './lib/verdict'
import { type Trip, EMPTY_TRIP, parseTrip, tripPath } from './lib/trip'
import { Broken } from './Broken'
import { CitiesScreen, CityScreen } from './Cities'
import { ForecastScreen } from './Forecast'
import { Icon, type IconName, LiftScene } from './Icons'
import { LiftHistory, Scorecard } from './Scorecard'
import { DataAge, Lines, ShareLink } from './Shared'
import { Showcase } from './Showcase'
import { StationScreen, StationsScreen } from './Station'
import { Remind, StaffCard, TimeBar } from './Tools'
import { TripScreen } from './Trip'

const REFRESH_MS = 60_000
const REROUTE_CHOICES = [10, 20, 30, 45, 60]
const WHEN_CHOICES: { min: number; label: string; icon: IconName }[] = [
  { min: 0, label: 'Now', icon: 'now' },
  { min: 60, label: 'In 1 hour', icon: 'hour1' },
  { min: 180, label: 'In 3 hours', icon: 'hour3' },
  { min: 360, label: 'In 6 hours', icon: 'hour6' },
  { min: 1440, label: 'This time tomorrow', icon: 'tomorrow' },
]
const POSITIONS: { id: string; label: string; icon: IconName }[] = [
  { id: 'street', label: 'Street', icon: 'street' },
  { id: 'mezzanine', label: 'Mezzanine', icon: 'mezzanine' },
  { id: 'platform', label: 'Platform', icon: 'platform' },
]

type View = { name: 'home' } | { name: 'lift'; liftId: string } | { name: 'replay'; id: string | null } | { name: 'about' } | { name: 'scorecard' } | { name: 'trip'; trip: Trip } | { name: 'station'; id: string; line: string | null } | { name: 'stations' } | { name: 'forecast' } | { name: 'cities' } | { name: 'city'; id: string }

function readPath(): View {
  const [kind, id, flag, more] = decodeURI(location.pathname).slice(1).split('/')
  if (kind === 'trip') return { name: 'trip', trip: parseTrip(id, flag, more) }
  if (kind === 'replay' || flag === 'replay') return { name: 'replay', id: (kind === 'replay' && id) || null }
  if (kind === 'lift' && id) return { name: 'lift', liftId: id }
  if (kind === 'station' && id) return { name: 'station', id, line: flag || null }
  if (kind === 'stations') return { name: 'stations' }
  if (kind === 'forecast') return { name: 'forecast' }
  if (kind === 'cities') return id ? { name: 'city', id } : { name: 'cities' }
  if (kind === 'about') return { name: 'about' }
  if (kind === 'scorecard') return { name: 'scorecard' }
  return { name: 'home' }
}

function useNow(ms = 15_000) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}

export default function App() {
  const [view, setView] = useState<View>(readPath)
  const [stations, setStations] = useState<StationsFile | null>(null)
  const [live, setLive] = useState<LiveFile | null>(null)
  const [baseline, setBaseline] = useState<Row[] | null>(null)
  const [odds, setOdds] = useState<OddsFile | null>(null)
  const [liveError, setLiveError] = useState(false)
  const now = useNow()
  const lifts = useMemo(() => (stations ? allLifts(stations, live) : []), [stations, live])

  useEffect(() => listen(() => setView(readPath())), [])

  const refresh = useCallback(async () => {
    try {
      setLive(await loadLive())
      setLiveError(false)
    } catch {
      setLiveError(true)
      const cached = loadCache<LiveFile>('live')
      if (cached) setLive(cached)
    }
    loadOdds().then(setOdds, () => setOdds(loadCache<OddsFile>('odds')))
  }, [])

  useEffect(() => {
    loadStations().then(setStations, () => setStations(loadCache<StationsFile>('stations')))
    refresh()
    const t = setInterval(refresh, REFRESH_MS)
    return () => clearInterval(t)
  }, [refresh])

  // Past outages are only needed once a lift is open, so the home page stays small.
  const needsBaseline = view.name === 'lift' || view.name === 'replay' || view.name === 'trip' || view.name === 'station' || view.name === 'forecast'
  useEffect(() => {
    if (needsBaseline && !baseline) loadBaseline().then((b) => setBaseline(b.rows), () => setBaseline([]))
  }, [needsBaseline, baseline])

  // Each page names itself in the tab, so screen reader users and open tabs can tell them apart.
  useEffect(() => {
    const h1 = document.querySelector('#main h1')?.textContent
    const title = view.name === 'home' || !h1 ? 'Lift Odds: will the subway lift be back in time?' : `${h1} · Lift Odds`
    if (document.title !== title) document.title = title
  })

  // Every page is about New York, except the pages of the other cities.
  const call = view.name === 'city' ? EMERGENCY[view.id] : view.name === 'cities' ? undefined : '911'

  return (
    <div className="shell">
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); focusPage() }}>Skip to the page</a>
      <header className="top">
        <a href="/" className="brand">
          <Icon name="lift" />
          Lift Odds
        </a>
        <nav className="toplinks">
          <a href="/forecast">Forecast</a>
          <a href="/stations">Stations</a>
          <a href="/cities">Cities</a>
          <a href="/scorecard">Scorecard</a>
          <a href="/about">About</a>
        </nav>
      </header>
      <main id="main" tabIndex={-1} className={view.name === 'home' || view.name === 'forecast' || view.name === 'cities' ? 'page wide' : 'page'}>
        <Broken key={view.name}>
        {!stations ? (
          <p role="status">Loading lifts…</p>
        ) : view.name === 'cities' ? (
          <CitiesScreen live={live} lifts={stations.lifts.length} now={now} />
        ) : view.name === 'city' ? (
          <CityScreen key={view.id} id={view.id} now={now} />
        ) : view.name === 'about' ? (
          <About odds={odds} />
        ) : view.name === 'scorecard' ? (
          <Scorecard />
        ) : view.name === 'lift' ? (
          <LiftScreen key={view.liftId} liftId={view.liftId} stations={stations} live={live} odds={odds} baseline={baseline} now={now} liveError={liveError} />
        ) : view.name === 'forecast' ? (
          <ForecastScreen lifts={lifts} live={live} odds={odds} baseline={baseline} now={now} liveError={liveError} />
        ) : view.name === 'station' ? (
          <StationScreen key={view.id} id={view.id} line={view.line} lifts={lifts} live={live} odds={odds} baseline={baseline} now={now} liveError={liveError} />
        ) : view.name === 'stations' ? (
          <StationsScreen lifts={lifts} live={live} now={now} />
        ) : view.name === 'trip' ? (
          <TripScreen trip={view.trip} lifts={lifts} live={live} odds={odds} baseline={baseline} now={now} liveError={liveError} />
        ) : view.name === 'replay' ? (
          <Replay id={view.id} stations={stations} baseline={baseline} />
        ) : (
          <Home stations={stations} live={live} now={now} liveError={liveError} />
        )}
        </Broken>
      </main>
      <footer className="foot">
        <p>Not affiliated with the MTA. Lift data obtained from MTA servers and sent to you from ours, so it may not be real time.</p>
        <p>No location, account or tracking data is collected.</p>
        <p>
          Someone trapped in a lift: use the lift's emergency button or call {call ? <a href={`tel:${call}`}>{call}</a> : <><a href="tel:911">911</a> in the United States and Canada, <a href="tel:112">112</a> in Europe</>}.
        </p>
      </footer>
    </div>
  )
}

/** The lift map plus any lift the live feed lists that the map does not know yet. Such a lift is
 *  shown with the MTA's own text and marked unverified, never dropped. */
function allLifts(stations: StationsFile, live: LiveFile | null): LiftRow[] {
  const known = new Set(stations.lifts.map((l) => l.id))
  const extra: LiftRow[] = []
  for (const o of [...(live?.out_now ?? []), ...(live?.planned ?? [])]) {
    if (known.has(o.lift)) continue
    known.add(o.lift)
    extra.push({ id: o.lift, c: `new:${o.station}`, s: o.station, l: o.lines.split('/').filter(Boolean), a: null, b: null, t: `${o.serving} (not yet in our lift map, unverified)`, u: 1 })
  }
  return extra.length ? [...stations.lifts, ...extra] : stations.lifts
}

// ---------- Home: "My lift is out" ----------

function Home(props: {
  stations: StationsFile
  live: LiveFile | null
  now: Date
  liveError: boolean
}) {
  const { stations, live, now } = props
  const [q, setQ] = useState(() => {
    try {
      return localStorage.getItem('liftodds:lastStation') ?? ''
    } catch {
      return ''
    }
  })
  const outNow = useMemo(() => new Map((live?.out_now ?? []).map((o) => [o.lift, o])), [live])
  const all = useMemo(() => [...stationsOf(allLifts(stations, live)).values()], [stations, live])
  const [saved] = useSaved()

  const [showAll, setShowAll] = useState(false)
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const query = words.length > 0
  const card = (s: (typeof all)[number]) => ({ ...s, out: s.lifts.filter((l) => outNow.has(l.id)) })
  const found = all
    .filter((s) => (query ? words.every((w) => s.name.toLowerCase().includes(w)) : s.lifts.some((l) => outNow.has(l.id))))
    .map(card)
    .sort((a, b) => b.out.length - a.out.length || a.name.localeCompare(b.name))
  const groups = showAll ? found : found.slice(0, query ? 12 : 6)
  const mine = saved.flatMap((id) => all.filter((s) => s.id === id)).map(card)

  const checked = live ? new Date(live.checked_at) : null
  const stale = !checked || (now.getTime() - checked.getTime()) / 60000 > STALE_AFTER_MIN

  const tiles = (
    <div className="tiles">
      <button className="tile dark" onClick={() => go(tripPath(loadCache<Trip>('trip') ?? EMPTY_TRIP))}>
        <Icon name="trip" />
        <strong>Check my trip</strong>
        <span>Every lift on your way, there and back.</span>
      </button>
      <button className="tile" onClick={() => go('/stations')}>
        <Icon name="station" />
        <strong>Find a reliable station</strong>
        <span>See whose lifts break most, and what is nearby.</span>
      </button>
      <button className="tile" onClick={() => go('/forecast')}>
        <Icon name="forecast" />
        <strong>See the lift forecast</strong>
        <span>The whole city on one map, for the next 24 hours.</span>
      </button>
      <button className="tile" onClick={() => go('/scorecard')}>
        <Icon name="score" />
        <strong>See if we are right</strong>
        <span>Tested on 1,169 real outages, misses included.</span>
      </button>
    </div>
  )

  return (
    <>
      <section className="hero">
        <div className="hero-text">
          <h1>My lift is out</h1>
          <p className="lead">The sign gives one time. We show when lifts like yours really came back.</p>
          <label className="field">
            <span>Station</span>
            <input
              type="search"
              value={q}
              placeholder="Search, for example 125 St"
              autoComplete="off"
              onChange={(e) => {
                setQ(e.target.value)
                try {
                  localStorage.setItem('liftodds:lastStation', e.target.value)
                } catch {
                  /* storage unavailable */
                }
              }}
            />
          </label>
          <DataAge checked={checked} now={now} error={props.liveError} />
        </div>
        <LiftScene />
      </section>
      {!query && mine.length > 0 && (
        <section className="mine" aria-labelledby="mine">
          <h2 id="mine">My stations</h2>
          <ul className="stations">{mine.map((s) => <StationCard key={s.id} {...s} stale={stale} />)}</ul>
        </section>
      )}
      {!query && tiles}
      <p className="hint" role="status">
        {query
          ? found.length
            ? `${found.length} station${found.length === 1 ? '' : 's'} found. Open one to see all its lifts.`
            : 'No station with a lift matches. We only list stations with lifts, so a missing one may have stairs only.'
          : outNow.size > 0 && !stale
            ? `${outNow.size} step-free lift${outNow.size === 1 ? ' is' : 's are'} out right now.`
            : 'Search for your station.'}
      </p>
      <ul className="stations">{groups.map((s) => <StationCard key={s.id} {...s} stale={stale} />)}</ul>
      {groups.length < found.length && (
        <p>
          <button onClick={() => setShowAll(true)}>{query ? `Show all ${found.length} stations` : `Show all ${found.length} stations with a lift out`}</button>
        </p>
      )}
      {query && tiles}
      <Showcase live={live} lifts={stations.lifts.length} now={now} />
    </>
  )
}

/** One station: its status, then only the lifts that are out. The station page lists the rest. */
function StationCard({ id, name, lines, lifts, out, stale }: { id: string; name: string; lines: string[]; lifts: LiftRow[]; out: LiftRow[]; stale: boolean }) {
  const words = (
    <>
      <Icon name="station" />
      <span className="lift-words">
        <span className="lift-where">{name}</span>
        <Lines of={lines} />
        <span className="lift-meta">
          {stale ? 'Status unknown' : out.length ? <strong>✕ {out.length} of {lifts.length} lift{lifts.length === 1 ? '' : 's'} out now</strong> : `✓ No outage reported, ${lifts.length} lift${lifts.length === 1 ? '' : 's'}`}
        </span>
      </span>
    </>
  )
  return (
    <li className="station-card">
      {id.startsWith('new:') ? <div className="lift flat">{words}</div> : <a className="lift" href={`/station/${id}`}>{words}</a>}
      <ul className="lifts">
        {out.map((l) => (
          <li key={l.id}>
            <button className="lift out" onClick={() => go(`/lift/${l.id}`)}>
              <Icon name="liftOut" />
              <span className="lift-words">
                <span className="lift-where">{liftLabel(l)}</span>
                <span className="lift-meta"><strong>✕ Out now</strong> · When will it be back?</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </li>
  )
}

// ---------- Lift screen: the answer ----------

function LiftScreen(props: {
  liftId: string
  stations: StationsFile
  live: LiveFile | null
  odds: OddsFile | null
  baseline: Row[] | null
  now: Date
  liveError?: boolean
  /** Set when this is a replay: the real outage being replayed. */
  replay?: Row
}) {
  const { liftId, stations, live, odds, baseline, now, replay } = props
  const lift = allLifts(stations, live).find((l) => l.id === liftId)
  const [need, setNeed] = useState<{ inMin: number } | { at: Date }>({ inMin: 0 })
  const [revealed, setRevealed] = useState(false)
  const [position, setPosition] = useState<string | null>(null)
  const [reroute, setReroute] = useState<number | null>(null)
  const [noRoute, setNoRoute] = useState(false)
  const [alt, setAlt] = useState<Record<string, string> | null>(null)
  const [showMath, setShowMath] = useState(false)

  useEffect(() => {
    loadAlternatives().then((a) => setAlt(a[liftId] ?? {}), () => setAlt({}))
  }, [liftId])

  if (!lift) return <p>Unknown lift {liftId}. <a href="/">Back to stations</a></p>

  const outage: LiveOutage | undefined = live?.out_now.find((o) => o.lift === liftId)
  const planned = live?.planned.filter((o) => o.lift === liftId) ?? []
  const checked = live ? new Date(live.checked_at) : null
  const stale = !checked || (now.getTime() - checked.getTime()) / 60000 > STALE_AFTER_MIN
  const needInMin = 'at' in need ? Math.max(0, (need.at.getTime() - now.getTime()) / 60000) : need.inMin
  const view = outage && look({ outage, odds, baseline, now })

  return (
    <>
      {replay && (
        <p className="replay-banner" role="note">
          Replay, not live. A real outage from {new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'America/New_York' }).format(now)}, as it
          stood 30 minutes in. Our answer uses only outages from before this moment.
        </p>
      )}
      <p className="crumb">
        <a href="/">← Stations</a>
      </p>
      <h1>
        {lift.s}: {liftLabel(lift)}
      </h1>
      <p className="sub">
        <Lines of={lift.l} /> lift {lift.id}
        {lift.x ? ' · not run by NYC Transit' : ''}
      </p>
      {!replay && <DataAge checked={checked} now={now} error={props.liveError} />}

      {!outage ? (
        <section className="card">
          <Icon name="lift" size="l" />
          <p className="big">No reported outage for this lift.</p>
          <p>The MTA feed lists no current outage. That is not a promise it works: if it is out, use the MTA directions below and tell station staff.</p>
        </section>
      ) : (
        <>
          <section className="card">
            <Icon name="sign" size="l" />
            <h2>What the sign says</h2>
            <p>
              Out since {outage.since ? nyDateTime(new Date(outage.since), now) : 'unknown'} ({outage.reason}).
            </p>
            <p className="time">
              <span>Promised back</span>
              <strong>{outage.promised ? nyWhen(new Date(outage.promised), now) : 'no time given'}</strong>
            </p>
            {view && <Estimate look={view} now={now} checked={checked} />}
          </section>

          <fieldset className="choices">
            <legend>When do you need this lift?</legend>
            {WHEN_CHOICES.map((w) => (
              <button key={w.min} aria-pressed={'inMin' in need && need.inMin === w.min} onClick={() => setNeed({ inMin: w.min })}>
                <Icon name={w.icon} />
                {w.label}
              </button>
            ))}
          </fieldset>
          {view?.odds && !stale && (
            <TimeBar
              look={view} now={now} at={new Date(now.getTime() + needInMin * 60000)}
              onPick={(at) => setNeed(at <= now ? { inMin: 0 } : { at })}
              real={replay && revealed ? backAt(replay) : null}
            />
          )}

          {needInMin > 0 ? (
            <Plan outage={outage} odds={odds} baseline={baseline} checked={checked} now={now} needInMin={needInMin}>
              {!replay && (
                <Remind
                  at={new Date(now.getTime() + needInMin * 60000)} now={now} path={`/lift/${lift.id}`}
                  title={`Check the lift at ${lift.s}`} note={`${liftLabel(lift)} (${lift.id}) was out when you looked. See if it is back before you leave.`}
                />
              )}
            </Plan>
          ) : (
          <>
          <fieldset className="choices">
            <legend>Where are you?</legend>
            {POSITIONS.map((p) => (
              <button key={p.id} aria-pressed={position === p.id} onClick={() => setPosition(p.id)}>
                <Icon name={p.icon} />
                {p.label}
              </button>
            ))}
          </fieldset>

          <fieldset className="choices">
            <legend>How much longer is your other way?</legend>
            {REROUTE_CHOICES.map((m) => (
              <button key={m} aria-pressed={reroute === m && !noRoute} onClick={() => { setReroute(m); setNoRoute(false) }}>
                <span className="mins">+{m}</span> min
              </button>
            ))}
            <button aria-pressed={noRoute} onClick={() => { setNoRoute(true); setReroute(null) }}>
              <Icon name="none" />
              No other way
            </button>
          </fieldset>

          <Answer outage={outage} odds={odds} baseline={baseline} checked={checked} now={now} reroute={reroute} noRoute={noRoute} showMath={showMath} setShowMath={setShowMath} />
          </>
          )}
          {replay && <Outcome row={replay} now={now} open={revealed} setOpen={setRevealed} />}
        </>
      )}

      {!replay && <StaffCard lift={lift} position={position} />}

      {planned.length > 0 && (
        <section className="card">
          <Icon name="calendar" size="l" />
          <h2>Planned work on this lift</h2>
          <ul>
            {planned.map((p) => (
              <li key={`${p.since}`}>
                {p.since ? nyDateTime(new Date(p.since)) : '?'} to {p.promised ? nyDateTime(new Date(p.promised)) : '?'} ({p.reason})
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card">
        <Icon name="map" size="l" />
        <h2>The other way: MTA's published directions</h2>
        {!alt ? (
          <p>Loading directions…</p>
        ) : Object.keys(alt).length === 0 ? (
          <p>The MTA lists no directions for this lift. Ask station staff.</p>
        ) : (
          Object.entries(alt)
            .sort(([a], [b]) => (a === position ? -1 : b === position ? 1 : 0))
            .map(([pos, text]) => (
              <div key={pos} className={pos === position ? 'alt mine' : 'alt'}>
                <h3>{pos === 'any' ? 'Directions' : `If you are on the ${pos}`}</h3>
                <p>{text}</p>
              </div>
            ))
        )}
        {!replay && !lift.c.startsWith('new:') && (
          <p><a href={`/station/${lift.c}`}>Other stations with lifts near {lift.s}</a></p>
        )}
        <p className="small">These are the MTA's own directions and can be out of date. Check them against signs at the station.</p>
      </section>

      {lift.h && !replay && (
        <section className="card">
          <Icon name="wrench" size="l" />
          <h2>This lift's last 12 months</h2>
          <p>
            {lift.h[0]} breakdowns and {lift.h[1]} times people were trapped
            {lift.h[2] !== null ? `, available ${(lift.h[2] * 100).toFixed(1)}% of the time` : ''}.
          </p>
          <p className="small">From the MTA's monthly lift history. A high percentage can hide many short breakdowns.</p>
        </section>
      )}

      {!replay && <LiftHistory liftId={lift.id} />}

      <ShareLink />
    </>
  )
}

function Answer(props: {
  outage: LiveOutage
  odds: OddsFile | null
  baseline: Row[] | null
  checked: Date | null
  now: Date
  reroute: number | null
  noRoute: boolean
  showMath: boolean
  setShowMath: (v: boolean) => void
}) {
  const v = buildVerdict({ outage: props.outage, odds: props.odds, baseline: props.baseline, checkedAt: props.checked, now: props.now, rerouteMin: props.reroute, noOtherRoute: props.noRoute })
  const say = v.decision?.say ?? null
  const announce = useRef<string | null>(null)
  const [spoken, setSpoken] = useState('')
  useEffect(() => {
    // Announce to screen readers only when the verdict changes, not on every refresh.
    if (say !== announce.current) {
      announce.current = say
      setSpoken(v.head ?? '')
    }
  }, [say, v.head])

  const icon: IconName = say === 'GO' ? 'go' : say === 'WAIT' ? 'wait' : say === 'CLOSE CALL' ? 'close' : 'info'
  return (
    <section className={`verdict ${say ? say.toLowerCase().replace(' ', '-') : 'none'}`} aria-labelledby="verdict-head">
      <p className="sr-only" aria-live="polite">{spoken}</p>
      {v.block?.kind === 'stale' ? (
        <>
          <Icon name="warn" size="xl" />
          <p id="verdict-head" className="verdict-word">No verdict</p>
          <p>Our data is too old to advise you. Use the MTA directions below or ask station staff.</p>
        </>
      ) : v.block?.kind === 'no_other_route' ? (
        <>
          <Icon name="info" size="xl" />
          <p id="verdict-head" className="verdict-word">No other step-free way</p>
          <p>Waiting is not a real choice here. Read the MTA directions below and contact station staff for help.</p>
        </>
      ) : v.block?.kind === 'too_little_data' ? (
        <>
          <Icon name="info" size="xl" />
          <p id="verdict-head" className="verdict-word">Not enough history yet</p>
          <p>{v.look.note}</p>
          {v.look.promised && <p>The MTA promises it back {nyWhen(v.look.promised, props.now)}.</p>}
        </>
      ) : !v.decision ? (
        <>
          <p id="verdict-head" className="big">Choose how much longer your other way is.</p>
          <p>Then we can compare waiting with leaving now.</p>
        </>
      ) : (
        <>
          <Icon name={icon} size="xl" />
          <p id="verdict-head" className="verdict-word">{v.head}</p>
          <p className="verdict-body">{v.body}</p>
          <Basis look={v.look} />
          <button className="link" aria-expanded={props.showMath} onClick={() => props.setShowMath(!props.showMath)}>
            How we worked this out
          </button>
          {props.showMath && v.decision && (
            <div className="math">
              <p>
                Out for {duration(v.look.elapsedMin)} so far. For every possible wait we add the average minutes spent waiting to the chance it is still broken times the {props.reroute} extra minutes of the other way,
                and pick the smallest.
              </p>
              <p>
                Best plan: {v.decision.wait === 0 ? 'leave now' : `wait up to ${v.decision.wait} minutes, then leave`}. Average time lost:{' '}
                {v.decision.cost.toFixed(1)} minutes, against {props.reroute} if you leave now.
              </p>
            </div>
          )}
        </>
      )}
      {v.lateNight && <p className="warn">⚠ Late at night trains run less often. Waiting could mean missing the last train.</p>}
    </section>
  )
}

// ---------- What past outages say, in one card ----------

function sourceText(s: Source) {
  return s === 'recording' ? 'from our own recording' : 'recorded in 2018'
}

function Basis({ look: l }: { look: Look }) {
  if (!l.odds) return null
  return (
    <p className="small">
      Based on the {l.odds.n} most similar outages {sourceText(l.source)} that had also lasted this long
      {l.odds.widened ? ', for any reason, because too few had the same one' : ''}. All the others count a little too.
    </p>
  )
}

/** The sign gives one time. Past outages give two: even odds, and when you can rely on it. */
function Estimate({ look: l, now, checked }: { look: Look; now: Date; checked: Date | null }) {
  const stale = !checked || (now.getTime() - checked.getTime()) / 60000 > STALE_AFTER_MIN
  if (!l.odds || !l.half || stale) return null
  return (
    <div className="estimate">
      <h3>What usually happens</h3>
      <div className="times">
        <p className="time ours">
          <span>50-50 chance it is back by</span>
          <strong>{nyWhen(l.half, now)}</strong>
        </p>
        {l.most && (
          <p className="time ours">
            <span>{Math.round(RELY_AT * 10)} in 10 chance it is back by</span>
            <strong>{nyWhen(l.most, now)}</strong>
          </p>
        )}
      </div>
      <Basis look={l} />
    </div>
  )
}

// ---------- "I need it later" ----------

function Plan(props: { outage: LiveOutage; odds: OddsFile | null; baseline: Row[] | null; checked: Date | null; now: Date; needInMin: number; children?: ReactNode }) {
  const v = buildPlan({ outage: props.outage, odds: props.odds, baseline: props.baseline, checkedAt: props.checked, now: props.now, needInMin: props.needInMin })
  const by = nyWhen(v.at, props.now)
  const head = v.band === 'rely' ? 'PROBABLY BACK' : v.band === 'maybe' ? 'MAYBE. Have another way ready' : 'PLAN ANOTHER WAY'
  const icon: IconName = v.band === 'rely' ? 'check' : v.band === 'maybe' ? 'close' : 'detour'
  const sign = v.signSaysBack === null ? 'The sign gives no time.' : v.signSaysBack ? 'The sign says it will be back by then.' : 'The sign says it will still be out.'
  return (
    <section className={`verdict ${v.band ?? 'none'}`} aria-labelledby="plan-head" aria-live="polite">
      {v.block?.kind === 'stale' ? (
        <>
          <Icon name="warn" size="xl" />
          <p id="plan-head" className="verdict-word">No answer</p>
          <p>Our data is too old to advise you. Check again before you travel.</p>
        </>
      ) : v.block?.kind === 'too_little_data' ? (
        <>
          <Icon name="info" size="xl" />
          <p id="plan-head" className="verdict-word">Not enough history</p>
          <p>{v.look.note}</p>
          <p>{sign}</p>
        </>
      ) : v.block?.kind === 'planned_work' ? (
        <>
          <Icon name={icon} size="xl" />
          <p id="plan-head" className="verdict-word">{head}</p>
          <p className="verdict-body">This is planned work, so it follows a schedule. {sign} Schedules can slip.</p>
        </>
      ) : (
        <>
          <Icon name={icon} size="xl" />
          <p id="plan-head" className="verdict-word">{head}</p>
          <p className="verdict-body">
            {Math.round((v.chance ?? 0) * 100)}% chance it is back by {by}. {v.back} of {v.look.odds?.n} similar lifts were.
          </p>
          <p>{sign}</p>
          {v.band === 'rely' && <p>Check again before you leave. About 1 time in 20 we are wrong here.</p>}
          <Basis look={v.look} />
        </>
      )}
      {v.block?.kind !== 'stale' && props.children}
    </section>
  )
}

// ---------- Replay: a real 2018 outage the model never learned from ----------

/** The backtest learned from outages before this moment, so every outage after it is a fair test. */
const UNSEEN_FROM = Date.UTC(2018, 3, 16)
const ARRIVE_AFTER_MIN = 30

function Replay({ id, stations, baseline }: { id: string | null; stations: StationsFile; baseline: Row[] | null }) {
  const pool = useMemo(() => {
    const known = new Set(stations.lifts.map((l) => l.id))
    return (baseline ?? []).filter((r) => r[2] > ARRIVE_AFTER_MIN && known.has(r[4].split('@')[0]) && startOf(r[4]).getTime() >= UNSEEN_FROM)
  }, [stations, baseline])
  const row = pool.find((r) => r[4] === id)
  const another = useCallback(() => {
    const next = pool[Math.floor(Math.random() * pool.length)]
    if (next) go(`/replay/${next[4]}`, { replace: true })
  }, [pool])
  useEffect(() => {
    if (!row) another()
  }, [row, another])
  const now = useMemo(() => (row ? new Date(startOf(row[4]).getTime() + ARRIVE_AFTER_MIN * 60000) : null), [row])
  const known = useMemo(() => (baseline && now ? knownAt(baseline, now) : null), [baseline, now])

  if (baseline && !pool.length) return <p>The replay could not be loaded. <a href="/">Back to stations</a></p>
  if (!row || !now) return <p role="status">Finding an outage…</p>
  const lift = stations.lifts.find((l) => l.id === row[4].split('@')[0])!
  const start = startOf(row[4])
  const live: LiveFile = {
    checked_at: now.toISOString(),
    planned: [],
    out_now: [{
      lift: lift.id, station: lift.s, lines: lift.l.join('/'), serving: lift.t, reason: row[0], since: start.toISOString(),
      promised: row[1] === null ? null : new Date(start.getTime() + row[1] * 60000).toISOString(),
    }],
  }
  return (
    <>
      <LiftScreen key={row[4]} liftId={lift.id} stations={stations} live={live} odds={null} baseline={known} now={now} replay={row} />
      <p>
        <button className="secondary" onClick={another}>Replay another of {pool.length.toLocaleString('en-US')} outages</button>
      </p>
    </>
  )
}

const backAt = (row: Row) => new Date(startOf(row[4]).getTime() + row[2] * 60000)

function Outcome({ row, now, open, setOpen }: { row: Row; now: Date; open: boolean; setOpen: (v: boolean) => void }) {
  const back = backAt(row)
  const early = row[1] === null ? null : row[1] - row[2]
  return (
    <section className="card outcome">
      <button aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Hide what really happened' : 'Show what really happened'}
      </button>
      {open && (
        <div role="status">
          <p className="big">It came back {nyWhen(back, now)}, {duration(row[2] - ARRIVE_AFTER_MIN)} after you got there.</p>
          {early !== null && (
            <p>
              {Math.abs(early) < 5 ? 'The sign was right.' : early > 0 ? `That was ${duration(early)} before the sign said.` : `That was ${duration(-early)} after the sign said.`}
            </p>
          )}
        </div>
      )}
    </section>
  )
}

// ---------- About ----------

function About({ odds }: { odds: OddsFile | null }) {
  useEffect(() => {
    if (odds) saveCache('odds', odds)
  }, [odds])
  return (
    <>
      <h1>How Lift Odds works</h1>
      <p>
        Every minute we save the MTA's list of broken lifts, with the return time it promises. When a lift disappears from the list
        for two checks in a row, we count it as back. That gives us what was promised and when each lift really came back.
      </p>
      <p>
        For a lift that is out now, we find the 50 most similar past outages that had also lasted this long: same reason, closest
        promised length. How many of those were back in 10 minutes, or 3 hours,
        gives the chance for yours. All other past outages count a little too, so a few odd ones cannot swing the answer.
      </p>
      <ul>
        <li><strong>If you need it now,</strong> we compare waiting with your other way and pick the plan that loses the least time on average.</li>
        <li><strong>If you need it later,</strong> we say "probably back" only at {Math.round(RELY_AT * 100)}% or more. Below that, we tell you to have another way ready.</li>
        <li><strong>If you check a trip,</strong> we look at every lift at your stations, there and back, including planned work that has not started. The worst one decides the answer. We do not plan your route.</li>
        <li><strong>If you open the forecast,</strong> we ask the same question for every broken lift in the city, half hour by half hour, and add booked work. It cannot see a breakdown that has not happened.</li>
        <li><strong>If you look up a station,</strong> we show its lifts' breakdowns from the MTA's monthly figures, per lift, and the closest other stations with lifts. Where no figures are published, we say so.</li>
        <li><strong>If you look at another city,</strong> there is usually no promised time to compare, so we use the time of day the lift broke and how long it has been out. Boston has its own tested odds. <a href="/cities">See the cities</a>.</li>
      </ul>
      <p>
        Our own recording began in December 2026. Until it holds 50 outages like yours, we use 3,333 outages that Jeremia Kimelman
        recorded the same way in 2018 (<a href="https://www.jeremiak.com/blog/mta-elevator-estimated-return/">source</a>, CC BY 4.0).
        The <a href="/scorecard">scorecard</a> shows how well that works and why we think it still holds.
      </p>
      <h2>When we give no verdict</h2>
      <ul>
        <li>Our data is more than {STALE_AFTER_MIN} minutes old.</li>
        <li>Fewer than 10 similar lifts were ever out this long. We then show the MTA promise only.</li>
        <li>There is no other step-free way.</li>
      </ul>
      {odds && (
        <>
          <h2>Our recording so far</h2>
          <p>
            {odds.counts.finished} finished outages and {odds.counts.still_open} still open
            {odds.recording?.hours !== undefined ? `, from ${odds.recording.hours} hours of checks` : ''}.
            {odds.promises.n > 0 && odds.promises.share !== null
              ? ` ${odds.promises.back_by_first_promise} of ${odds.promises.n} were back by the first promised time.`
              : ''}
          </p>
        </>
      )}
      <p>
        <a href="https://github.com/AchsahGraceW/LiftOdds">Source code and data notes on GitHub</a>
      </p>
      <p className="small">Lift levels are read from the MTA's text: {levelLabel('street')}, {levelLabel('mezzanine')} and platforms.</p>
    </>
  )
}
