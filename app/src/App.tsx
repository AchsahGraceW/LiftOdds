import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import './App.css'
import {
  type LiftRow, type LiveFile, type LiveOutage, type OddsFile, type StationsFile,
  levelLabel, liftLabel, loadAlternatives, loadLive, loadOdds, loadStations, saveCache, loadCache,
} from './lib/data'
import { STALE_AFTER_MIN } from './lib/decide'
import { ago, duration, nyClock, nyDateTime } from './lib/time'
import { buildVerdict } from './lib/verdict'
import { LiftHistory, Scorecard } from './Scorecard'

const REFRESH_MS = 60_000
const REROUTE_CHOICES = [10, 20, 30, 45, 60]
const POSITIONS = [
  { id: 'street', label: 'Street' },
  { id: 'mezzanine', label: 'Mezzanine' },
  { id: 'platform', label: 'Platform' },
]

type View = { name: 'home' } | { name: 'lift'; liftId: string; replay: boolean } | { name: 'about' } | { name: 'scorecard' }

function readHash(): View {
  const h = decodeURIComponent(location.hash.replace(/^#\/?/, ''))
  const [kind, id, flag] = h.split('/')
  if (kind === 'lift' && id) return { name: 'lift', liftId: id, replay: flag === 'replay' }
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
  const [view, setView] = useState<View>(readHash)
  const [stations, setStations] = useState<StationsFile | null>(null)
  const [live, setLive] = useState<LiveFile | null>(null)
  const [replay, setReplay] = useState<LiveFile | null>(null)
  const [odds, setOdds] = useState<OddsFile | null>(null)
  const [liveError, setLiveError] = useState(false)
  const now = useNow()

  useEffect(() => {
    const onHash = () => setView(readHash())
    addEventListener('hashchange', onHash)
    return () => removeEventListener('hashchange', onHash)
  }, [])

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
    fetch('/data/replay.json').then((r) => (r.ok ? r.json() : null)).then(setReplay, () => null)
    refresh()
    const t = setInterval(refresh, REFRESH_MS)
    return () => clearInterval(t)
  }, [refresh])

  const go = (v: View) => {
    location.hash = v.name === 'lift' ? `/lift/${v.liftId}${v.replay ? '/replay' : ''}` : v.name === 'home' ? '/' : `/${v.name}`
  }

  return (
    <div className="shell">
      <header className="top">
        <a href="#/" className="brand" onClick={() => go({ name: 'home' })}>
          Lift Odds
        </a>
        <nav className="toplinks">
          <a href="#/scorecard">Scorecard</a>
          <a href="#/about">How it works</a>
        </nav>
      </header>
      <main id="main" className="page">
        {!stations ? (
          <p role="status">Loading lifts…</p>
        ) : view.name === 'about' ? (
          <About odds={odds} />
        ) : view.name === 'scorecard' ? (
          <Scorecard />
        ) : view.name === 'lift' ? (
          <LiftScreen
            liftId={view.liftId}
            replay={view.replay}
            stations={stations}
            live={view.replay ? replay : live}
            odds={odds}
            now={view.replay && replay ? new Date(new Date(replay.checked_at).getTime() + 30_000) : now}
            realNow={now}
            liveError={!view.replay && liveError}
          />
        ) : (
          <Home stations={stations} live={live} replay={replay} now={now} liveError={liveError} onPick={(id, r) => go({ name: 'lift', liftId: id, replay: r })} />
        )}
      </main>
      <footer className="foot">
        <p>Not affiliated with the MTA. Lift data obtained from MTA servers.</p>
        <p>No location, account or tracking data is collected.</p>
        <p>
          Someone trapped in a lift: use the lift's emergency button or call <a href="tel:911">911</a>.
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
  replay: LiveFile | null
  now: Date
  liveError: boolean
  onPick: (liftId: string, replay: boolean) => void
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
  const byStation = useMemo(() => {
    const m = new Map<string, LiftRow[]>()
    for (const l of allLifts(stations, live)) {
      const key = `${l.s}|${l.c}`
      m.set(key, [...(m.get(key) ?? []), l])
    }
    return m
  }, [stations, live])

  const query = q.trim().toLowerCase()
  const groups = [...byStation.entries()]
    .filter(([key]) => !query || key.toLowerCase().includes(query))
    .map(([key, lifts]) => ({ key, name: key.split('|')[0], lifts, out: lifts.filter((l) => outNow.has(l.id)).length }))
    .sort((a, b) => b.out - a.out || a.name.localeCompare(b.name))
    .slice(0, query ? 40 : 15)

  const checked = live ? new Date(live.checked_at) : null
  const stale = !checked || (now.getTime() - checked.getTime()) / 60000 > STALE_AFTER_MIN

  return (
    <>
      <h1>My lift is out</h1>
      <DataAge checked={checked} now={now} error={props.liveError} />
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
      {!query && (
        <p className="hint">
          {outNow.size > 0 && !stale
            ? `${outNow.size} step-free lift${outNow.size === 1 ? ' is' : 's are'} out right now. Stations with outages are listed first.`
            : 'Search for your station.'}
        </p>
      )}
      <ul className="stations">
        {groups.map((g) => (
          <li key={g.key}>
            <h2>
              {g.name} {g.out > 0 && <span className="tag">{g.out} out now</span>}
            </h2>
            <ul className="lifts">
              {g.lifts.map((l) => {
                const o = outNow.get(l.id)
                return (
                  <li key={l.id}>
                    <button className={o ? 'lift out' : 'lift'} onClick={() => props.onPick(l.id, false)}>
                      <span className="lift-where">{liftLabel(l)}</span>
                      <span className="lift-meta">
                        {o ? <strong>✕ Out now</strong> : 'No reported outage'} · {l.l.join(' ')} · {l.id}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </li>
        ))}
      </ul>
      {props.replay && props.replay.out_now.length > 0 && (
        <section className="replay-box">
          <h2>Nothing broken near you?</h2>
          <p>Try a replay of a real outage from our recording.</p>
          <button className="secondary" onClick={() => props.onPick(props.replay!.out_now[0].lift, true)}>
            Replay a real outage
          </button>
        </section>
      )}
    </>
  )
}

function DataAge({ checked, now, error }: { checked: Date | null; now: Date; error?: boolean }) {
  if (!checked) return <p className="age bad">⚠ No lift data yet. {error ? 'The MTA feed could not be reached.' : ''}</p>
  const ageMin = (now.getTime() - checked.getTime()) / 60000
  const stale = ageMin > STALE_AFTER_MIN
  return (
    <p className={stale ? 'age bad' : 'age'} role={stale ? 'alert' : undefined}>
      {stale ? '⚠ ' : ''}MTA lift data checked {ago(checked, now)}
      {stale ? `. Our data is ${Math.round(ageMin)} minutes old, so we give no verdict.` : '.'}
    </p>
  )
}

// ---------- Lift screen: the answer ----------

function LiftScreen(props: {
  liftId: string
  replay: boolean
  stations: StationsFile
  live: LiveFile | null
  odds: OddsFile | null
  now: Date
  realNow: Date
  liveError: boolean
}) {
  const { liftId, stations, live, odds, now } = props
  const lift = allLifts(stations, live).find((l) => l.id === liftId)
  const [position, setPosition] = useState<string | null>(null)
  const [reroute, setReroute] = useState<number | null>(null)
  const [noRoute, setNoRoute] = useState(false)
  const [alt, setAlt] = useState<Record<string, string> | null>(null)
  const [showMath, setShowMath] = useState(false)

  useEffect(() => {
    loadAlternatives().then((a) => setAlt(a[liftId] ?? {}), () => setAlt({}))
  }, [liftId])

  if (!lift) return <p>Unknown lift {liftId}. <a href="#/">Back to stations</a></p>

  const outage: LiveOutage | undefined = live?.out_now.find((o) => o.lift === liftId)
  const planned = live?.planned.filter((o) => o.lift === liftId) ?? []
  const checked = live ? new Date(live.checked_at) : null

  return (
    <>
      {props.replay && <p className="replay-banner" role="note">Replay, not live. A real outage from our recording, shown as it was at the time.</p>}
      <p className="crumb">
        <a href="#/">← Stations</a>
      </p>
      <h1>
        {lift.s}: {liftLabel(lift)}
      </h1>
      <p className="sub">
        {lift.l.join(' ')} · lift {lift.id}
        {lift.x ? ' · not run by NYC Transit' : ''}
      </p>
      <DataAge checked={checked} now={now} error={props.liveError} />

      {!outage ? (
        <section className="card">
          <p className="big">No reported outage for this lift.</p>
          <p>The MTA feed lists no current outage. That is not a promise it works: if it is out, use the MTA directions below and tell station staff.</p>
        </section>
      ) : (
        <>
          <section className="card">
            <h2>What the sign says</h2>
            <p>
              Out since {outage.since ? nyDateTime(new Date(outage.since)) : 'unknown'} ({outage.reason}).
            </p>
            <p>
              Promised back: <strong>{outage.promised ? nyDateTime(new Date(outage.promised)) : 'no time given'}</strong>
            </p>
          </section>

          <fieldset className="choices">
            <legend>Where are you?</legend>
            {POSITIONS.map((p) => (
              <button key={p.id} aria-pressed={position === p.id} onClick={() => setPosition(p.id)}>
                {p.label}
              </button>
            ))}
          </fieldset>

          <fieldset className="choices">
            <legend>How much longer is your other way?</legend>
            {REROUTE_CHOICES.map((m) => (
              <button key={m} aria-pressed={reroute === m && !noRoute} onClick={() => { setReroute(m); setNoRoute(false) }}>
                +{m} min
              </button>
            ))}
            <button aria-pressed={noRoute} onClick={() => { setNoRoute(true); setReroute(null) }}>
              No other way
            </button>
          </fieldset>

          <Answer outage={outage} odds={odds} checked={checked} now={now} reroute={reroute} noRoute={noRoute} showMath={showMath} setShowMath={setShowMath} />
        </>
      )}

      {planned.length > 0 && (
        <section className="card">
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
        <p className="small">These are the MTA's own directions and can be out of date. Check them against signs at the station.</p>
      </section>

      {lift.h && (
        <section className="card">
          <h2>This lift's last 12 months</h2>
          <p>
            {lift.h[0]} breakdowns and {lift.h[1]} times people were trapped
            {lift.h[2] !== null ? `, available ${(lift.h[2] * 100).toFixed(1)}% of the time` : ''}.
          </p>
          <p className="small">From the MTA's monthly lift history. A high percentage can hide many short breakdowns.</p>
        </section>
      )}

      {!props.replay && <LiftHistory liftId={lift.id} />}

      <ShareLink liftId={lift.id} replay={props.replay} />
    </>
  )
}

function Answer(props: {
  outage: LiveOutage
  odds: OddsFile | null
  checked: Date | null
  now: Date
  reroute: number | null
  noRoute: boolean
  showMath: boolean
  setShowMath: (v: boolean) => void
}) {
  const v = buildVerdict({ outage: props.outage, odds: props.odds, checkedAt: props.checked, now: props.now, rerouteMin: props.reroute, noOtherRoute: props.noRoute })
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

  const icon = say === 'GO' ? '➜' : say === 'WAIT' ? '⏸' : say === 'CLOSE CALL' ? '≈' : 'ⓘ'
  return (
    <section className={`verdict ${say ? say.toLowerCase().replace(' ', '-') : 'none'}`} aria-labelledby="verdict-head">
      <p className="sr-only" aria-live="polite">{spoken}</p>
      {v.block?.kind === 'stale' ? (
        <>
          <p id="verdict-head" className="verdict-word"><span aria-hidden="true">⚠</span> No verdict</p>
          <p>Our data is too old to advise you. Use the MTA directions below or ask station staff.</p>
        </>
      ) : v.block?.kind === 'no_other_route' ? (
        <>
          <p id="verdict-head" className="verdict-word"><span aria-hidden="true">ⓘ</span> No other step-free way</p>
          <p>Waiting is not a real choice here. Read the MTA directions below and contact station staff for help.</p>
        </>
      ) : v.block?.kind === 'too_little_data' ? (
        <>
          <p id="verdict-head" className="verdict-word"><span aria-hidden="true">ⓘ</span> Not enough history yet</p>
          <p>{v.oddsNote}</p>
          {v.promised && <p>The MTA promises it back at <strong>{nyClock(v.promised)}</strong>.</p>}
        </>
      ) : !v.decision ? (
        <>
          <p id="verdict-head" className="verdict-word"><span aria-hidden="true">ⓘ</span> Choose how much longer your other way is</p>
          <p>Then we can compare waiting with leaving now.</p>
        </>
      ) : (
        <>
          <p id="verdict-head" className="verdict-word"><span aria-hidden="true">{icon}</span> {v.head}</p>
          <p className="verdict-body">{v.body}</p>
          {v.widened && v.groupLabel && <p className="small">Based on the wider group "{v.groupLabel}", because the narrow group has fewer than 10 outages.</p>}
          {v.usual && v.promised && (
            <p>
              The sign says {nyClock(v.promised)}. Of {v.usual.n} similar outages, {v.usual.backWithin60} were back within the next hour.
            </p>
          )}
          <button className="link" aria-expanded={props.showMath} onClick={() => props.setShowMath(!props.showMath)}>
            How we worked this out
          </button>
          {props.showMath && v.decision && (
            <div className="math">
              <p>
                Out for {duration(v.elapsedMin)} so far. Similar outages: {v.groupLabel} ({v.n}). For every possible wait we add the
                average minutes spent waiting to the chance it is still broken times the {props.reroute} extra minutes of the other way,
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

function ShareLink({ liftId, replay }: { liftId: string; replay: boolean }) {
  const [copied, setCopied] = useState(false)
  const url = `${location.origin}${location.pathname}#/lift/${liftId}${replay ? '/replay' : ''}`
  return (
    <p>
      <button
        className="secondary"
        onClick={async () => {
          try {
            if (navigator.share) await navigator.share({ title: 'Lift Odds', url })
            else {
              await navigator.clipboard.writeText(url)
              setCopied(true)
            }
          } catch {
            /* user cancelled share */
          }
        }}
      >
        Share this answer
      </button>
      {copied && <span role="status"> Link copied.</span>}
    </p>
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
        For a lift that is out now, we look at similar past outages (same reason, similar promised length) and work out the chance
        it is back within each minute of the next hour. We compare waiting with your other way and pick the plan that loses the
        least time on average.
      </p>
      <h2>When we give no verdict</h2>
      <ul>
        <li>Our data is more than {STALE_AFTER_MIN} minutes old.</li>
        <li>We have fewer than 10 similar outages. We then show the MTA promise only.</li>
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
