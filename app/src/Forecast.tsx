import { useEffect, useMemo, useState } from 'react'
import { Icon, type IconName } from './Icons'
import { DataAge, ShareLink } from './Shared'
import { type ImpactFile, type LiftRow, type LiveFile, type NetworkFile, type OddsFile, liftLabel, loadImpact, loadNetwork } from './lib/data'
import { STALE_AFTER_MIN } from './lib/decide'
import { type LiftAt, type State, type StationAt, forecastAt, longestOut, overdue, steps, watch } from './lib/forecast'
import type { Row } from './lib/model'
import { go } from './lib/nav'
import { duration, nyClock, nyWhen } from './lib/time'

/** The same three answers as everywhere else in the app, each with its own shape as well as colour. */
const STATES: { state: State; icon: IconName; label: string; heading: string }[] = [
  { state: 'unlikely', icon: 'remove', label: 'probably out', heading: 'Plan another way' },
  { state: 'maybe', icon: 'close', label: 'may be back', heading: 'Have another way ready' },
  { state: 'rely', icon: 'check', label: 'probably back', heading: 'Probably back' },
  { state: 'unknown', icon: 'info', label: 'we cannot say', heading: 'We cannot say. Plan as if it is out' },
]

const PLAY_MS = 190
const AREAS = [
  { id: '', name: 'Whole city' },
  { id: 'M', name: 'Manhattan' },
  { id: 'Bk', name: 'Brooklyn' },
  { id: 'Q', name: 'Queens' },
  { id: 'Bx', name: 'Bronx' },
]

export function ForecastScreen(props: {
  lifts: LiftRow[]
  live: LiveFile | null
  odds: OddsFile | null
  baseline: Row[] | null
  now: Date
  liveError: boolean
}) {
  const { lifts, live, odds, baseline, now, liveError } = props
  const [net, setNet] = useState<NetworkFile | null | 'missing'>(null)
  const [step, setStep] = useState(0)
  const [playing, setPlaying] = useState(false)
  useEffect(() => {
    loadNetwork().then(setNet, () => setNet('missing'))
  }, [])

  const fresh = live && (now.getTime() - new Date(live.checked_at).getTime()) / 60000 <= STALE_AFTER_MIN ? live : null
  const watched = useMemo(() => (fresh && baseline ? watch({ lifts, live: fresh, odds, baseline, now }) : null), [lifts, fresh, odds, baseline, now])
  const times = useMemo(() => steps(now), [now])
  const last = times.length - 1
  const at = times[step]
  const stations = useMemo(() => (watched ? forecastAt(watched, now, at) : []), [watched, now, at])

  useEffect(() => {
    if (!playing) return
    const t = setInterval(() => setStep((s) => Math.min(last, s + 1)), PLAY_MS)
    return () => clearInterval(t)
  }, [playing, last])
  if (playing && step >= last) setPlaying(false)

  const count = (s: State) => stations.filter((x) => x.state === s).length
  const shown = STATES.filter((s) => s.state !== 'unknown' || count('unknown') > 0)
  const words = shown.map((s) => `${count(s.state)} ${s.label}`).join(', ')
  const map = net && net !== 'missing' ? net : null

  return (
    <>
      <p className="crumb"><a href="/">← Home</a></p>
      <h1>The lift forecast</h1>
      <p className="lead">Every station with a broken or booked lift, for any time in the next 24 hours. Drag the time to when you travel.</p>
      <DataAge checked={live ? new Date(live.checked_at) : null} now={now} error={liveError} />

      <div className="sky">
        <section className="sky-when" aria-labelledby="sky-time">
          <h2 id="sky-time" className="sky-clock">{step === 0 ? `Now, ${nyClock(now)}` : nyWhen(at, now)}</h2>
          {!fresh ? (
            <p role="alert" className="sky-none">No forecast. Our lift data is too old, so we cannot say which lifts work.</p>
          ) : !watched ? (
            <p role="status">Working out the odds…</p>
          ) : (
            <>
              <input
                type="range" className="slider" min={0} max={last} step={1} value={step}
                aria-label="Time you travel" aria-valuetext={`${step === 0 ? 'Now' : nyWhen(at, now)}: ${words}`}
                onChange={(e) => { setPlaying(false); setStep(Number(e.target.value)) }}
              />
              <p className="slider-ends" aria-hidden="true"><span>Now</span><span>+12 h</span><span>+24 h</span></p>
            </>
          )}
        </section>
        {watched && (
          <div className="sky-sum">
            <dl className="sky-count">
              {shown.map((s) => (
                <div key={s.state} className={s.state}>
                  <dt><Icon name={s.icon} size="s" />{s.label}</dt>
                  <dd>{count(s.state)}</dd>
                </div>
              ))}
            </dl>
            <button className="secondary" onClick={() => { if (step >= last) setStep(0); setPlaying(!playing) }}>
              <Icon name={playing ? 'wait' : step >= last ? 'replay' : 'play'} size="s" />
              {playing ? 'Pause' : 'Play the next 24 hours'}
            </button>
          </div>
        )}
        {map && <CityMap net={map} stations={stations} />}
        {net === 'missing' && <p role="alert">The map could not be loaded. The list has the same answer.</p>}
        {fresh && watched && <StationList stations={stations} at={at} now={now} />}
      </div>

      {fresh && <WrongSigns live={fresh} now={now} />}
      <Limits />
      <ShareLink label="Share the forecast" />
    </>
  )
}

/** The map in words: this is what a screen reader gets, and it changes with the time. */
function StationList({ stations, at, now }: { stations: StationAt[]; at: Date; now: Date }) {
  return (
    <section className="sky-list" aria-label="Stations to check at this time">
      {stations.length === 0 && <p>No outage or booked work is reported for this time.</p>}
      {STATES.map((s) => {
        const here = stations.filter((x) => x.state === s.state)
        return here.length > 0 && (
          <section key={s.state} aria-labelledby={`g-${s.state}`}>
            <h3 id={`g-${s.state}`} className={s.state}><Icon name={s.icon} size="s" />{s.heading}</h3>
            <ul>{here.map((x) => <StationLine key={x.id} station={x} at={at} now={now} />)}</ul>
          </section>
        )
      })}
      <p className="small">
        One lift out does not always close a station: you may not need that lift. Work the MTA has booked counts from an hour before it starts.
      </p>
    </section>
  )
}

function StationLine({ station, at, now }: { station: StationAt; at: Date; now: Date }) {
  return (
    <li>
      <a href={`/station/${station.id}`}>{station.name}</a>
      {station.lifts.map((l) => (
        <span key={l.lift.id}>{liftLabel(l.lift)}: {lineFor(l, at, now)}</span>
      ))}
    </li>
  )
}

function lineFor(l: LiftAt, at: Date, now: Date): string {
  if (l.booked) return `booked work${l.booked.promised ? ` until ${nyWhen(new Date(l.booked.promised), now)}` : ''}.`
  if (at <= now) return 'out now.'
  if (l.chance !== null) return `${Math.round(l.chance * 100)}% chance it is back.`
  if (l.state === 'unknown') {
    const until = l.outage?.promised ? new Date(l.outage.promised) : null
    return `out too long for us to give odds. ${!until ? 'The sign gives no time.' : until > at ? `The sign says out until ${nyWhen(until, now)}.` : `The sign says back ${nyWhen(until, now)}.`}`
  }
  return l.state === 'maybe' ? 'planned work should be over, but schedules slip.' : 'planned work will still be going on.'
}

// ---------- The map ----------

/** Our own drawing. The list under it says the same in words, so it is hidden from screen readers. */
function CityMap({ net, stations }: { net: NetworkFile; stations: StationAt[] }) {
  const [everyone, setEveryone] = useState(false)
  const [area, setArea] = useState('')
  const [picked, setPicked] = useState<string | null>(null)
  const [W, H] = net.size
  const stepFree = useMemo(() => net.stations.filter((s) => s[4]).length, [net])
  const where = useMemo(() => new Map(net.stations.map((s) => [s[0], s])), [net])
  const box = useMemo(() => frame(net, area), [net, area])
  const k = box.w / W // keeps every mark the same size on screen when zoomed in

  const marks = stations.flatMap((s) => {
    const p = where.get(s.id)
    return p ? [{ ...s, x: p[2], y: p[3] }] : []
  })
  const p = picked === null ? undefined : where.get(picked)
  const state = stations.find((s) => s.id === picked)
  return (
    <section className="sky-map" aria-label="Map">
      <div className="switch" role="group" aria-label="Stations to show">
        <button aria-pressed={everyone} onClick={() => setEveryone(true)}>All {net.stations.length} stations</button>
        <button aria-pressed={!everyone} onClick={() => setEveryone(false)}>{stepFree} step-free</button>
      </div>
      <svg className={everyone ? 'city everyone' : 'city'} viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`} style={{ aspectRatio: `${W} / ${H}` }} aria-hidden="true" focusable="false">
        <path className="city-land" d={net.land} />
        <path className="city-track" d={net.tracks} style={{ strokeWidth: 5 * k }} />
        {net.stations.map(([id, name, x, y, ada, , lifts]) => (
          <circle key={id} className={ada ? 'city-free' : 'city-stairs'} cx={x} cy={y} r={(ada ? 8 : 6) * k} onClick={lifts && (() => setPicked(id))}>
            <title>{name}</title>
          </circle>
        ))}
        {[...marks].reverse().map((s) => (
          <g key={s.id} className={`city-mark ${s.state}`} transform={`translate(${s.x} ${s.y}) scale(${k})`} onClick={() => setPicked(s.id)}>
            <title>{s.name}</title>
            <circle className="hit" r={44} />
            <circle className="city-disc" r={23} />
            <path d={GLYPH[s.state]} />
          </g>
        ))}
        {p && <circle className="city-pick" cx={p[2]} cy={p[3]} r={33 * k} style={{ strokeWidth: 6 * k }} />}
      </svg>
      <p className="city-picked" role="status">
        {p ? (
          <>
            <strong>{p[1]}</strong>
            <span>{state ? STATES.find((s) => s.state === state.state)!.heading : 'No outage reported for this time'}</span>
            <button onClick={() => go(`/station/${p[0]}`)}>Open station</button>
          </>
        ) : (
          <span>Tap a station to see its name.</span>
        )}
      </p>
      <div className="switch areas" role="group" aria-label="Zoom the map">
        {AREAS.map((a) => <button key={a.id} aria-pressed={area === a.id} onClick={() => setArea(a.id)}>{a.name}</button>)}
      </div>
    </section>
  )
}

const GLYPH: Record<State, string> = {
  unlikely: 'M-9-9L9 9M9-9L-9 9',
  maybe: 'M-12 2c4-8 8-8 12 0s8 8 12 0',
  rely: 'M-10 1l7 7L10-7',
  unknown: 'M0-10V3M0 10v.5',
}

/** The part of the map to show: the whole city, or one borough at the same shape. */
function frame(net: NetworkFile, area: string): { x: number; y: number; w: number; h: number } {
  const [W, H] = net.size
  const inside = net.stations.filter((s) => s[5] === area)
  if (!inside.length) return { x: 0, y: 0, w: W, h: H }
  const xs = inside.map((s) => s[2])
  const ys = inside.map((s) => s[3])
  const [x1, x2, y1, y2] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const w = Math.max(x2 - x1 + 80, ((y2 - y1 + 80) * W) / H)
  const h = (w * H) / W
  return { x: (x1 + x2 - w) / 2, y: (y1 + y2 - h) / 2, w, h }
}

// ---------- Signs that are already wrong ----------

const longDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'America/New_York' })

function WrongSigns({ live, now }: { live: LiveFile; now: Date }) {
  const late = overdue(live, now)
  const long = longestOut(live)
  return (
    <section className="card" aria-labelledby="wrong">
      <Icon name="sign" size="l" />
      <h2 id="wrong">
        {late.length ? `${late.length} sign${late.length === 1 ? ' is' : 's are'} already wrong right now` : 'No sign has passed its time right now'}
      </h2>
      {late.length > 0 && (
        <>
          <p>The time on the sign has passed, and the MTA still lists the lift as out.</p>
          <ul className="plain">
            {late.slice(0, 8).map(({ outage, lateMin }) => (
              <li key={`${outage.lift}${outage.since}`}>
                <a href={`/lift/${outage.lift}`}>{outage.station}, {outage.lift}</a>: promised {nyWhen(new Date(outage.promised!), now)}, {duration(lateMin)} ago.
              </li>
            ))}
          </ul>
        </>
      )}
      {long?.since && (
        <p>
          Out the longest: <a href={`/lift/${long.lift}`}>{long.station}, {long.lift}</a>, since {longDate.format(new Date(long.since))}. That is {duration((now.getTime() - new Date(long.since).getTime()) / 60000)}.
        </p>
      )}
    </section>
  )
}

function Limits() {
  const [impact, setImpact] = useState<ImpactFile | null>(null)
  useEffect(() => {
    loadImpact().then(setImpact, () => setImpact(null))
  }, [])
  return (
    <section className="card">
      <Icon name="info" size="l" />
      <h2>What this cannot tell you</h2>
      <p>
        It follows lifts that are out now and work that is booked. It cannot see the next breakdown
        {impact ? `, and about ${Math.round(impact.now.breakdowns / 365)} lifts break down in the city on a normal day` : ''}. Check again before you leave.
      </p>
      <p className="small">
        Our own map, drawn from open data: stations from <a href="https://data.ny.gov/d/5f5g-n3cz">NY Open Data</a>, shoreline from{' '}
        <a href="https://data.cityofnewyork.us/d/gthc-hcne">NYC Open Data</a>. The Staten Island Railway is in the list but not on the map.
      </p>
    </section>
  )
}
