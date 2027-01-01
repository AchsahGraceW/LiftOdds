import { useEffect, useMemo, useState } from 'react'
import { Icon } from './Icons'
import { DataAge, ShareLink } from './Shared'
import { type LiftRow, type LiveFile, type PlacesFile, liftLabel, loadPlaces } from './lib/data'
import { STALE_AFTER_MIN } from './lib/decide'
import { go } from './lib/nav'
import { type Station, type StationRecord, monthAt, nearby, ranking, recordOf, stationsOf } from './lib/places'
import { nyDateTime, nyWhen } from './lib/time'
import { EMPTY_TRIP, bookedAhead, tripPath } from './lib/trip'

interface Props {
  lifts: LiftRow[]
  live: LiveFile | null
  now: Date
  liveError: boolean
}

function usePlaces() {
  const [places, setPlaces] = useState<PlacesFile | null | 'missing'>(null)
  useEffect(() => {
    loadPlaces().then(setPlaces, () => setPlaces('missing'))
  }, [])
  return places
}

/** Lifts out now, or null when the feed is too old to say. */
function outNow(live: LiveFile | null, now: Date): Set<string> | null {
  if (!live || (now.getTime() - new Date(live.checked_at).getTime()) / 60000 > STALE_AFTER_MIN) return null
  return new Set(live.out_now.map((o) => o.lift))
}

const monthName = (d: Date) => new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(d)

export function StationScreen({ id, lifts, live, now, liveError }: Props & { id: string }) {
  const places = usePlaces()
  const all = useMemo(() => stationsOf(lifts), [lifts])
  const booked = useMemo(() => bookedAhead([id], lifts, live, now), [id, lifts, live, now])
  const station = all.get(id)
  if (!station) return <p>We have no lifts for this station. <a href="/stations">See all stations</a></p>
  const file = places === 'missing' ? null : places
  const record = recordOf(file, id)
  const out = outNow(live, now)
  const broken = out && station.lifts.filter((l) => out.has(l.id)).length
  return (
    <>
      <p className="crumb"><a href="/stations">← All stations</a></p>
      <h1>{station.name}</h1>
      <p className="sub">{station.lines.join(' ')}{file?.stations[id]?.ada === 2 ? ' · Step-free in one direction only' : ''}</p>
      <DataAge checked={live ? new Date(live.checked_at) : null} now={now} error={liveError} />

      <section className={`verdict ${broken === null ? 'none' : broken ? 'unlikely' : 'rely'}`} aria-labelledby="st-head">
        <Icon name={broken === null ? 'warn' : broken ? 'liftOut' : 'check'} size="xl" />
        <p id="st-head" className="verdict-word">
          {broken === null ? 'No answer' : broken ? `${broken} of ${station.lifts.length} out now` : 'No lift reported out'}
        </p>
        <p className="verdict-body">
          {broken === null ? 'Our data is too old to say which lifts work.' : broken ? 'Open the lift below to see when it will probably be back.' : 'A lift can still break, so check again before you leave.'}
        </p>
      </section>

      <ul className="lifts" aria-label="Lifts at this station">
        {station.lifts.map((l) => (
          <li key={l.id}>
            <button className={out?.has(l.id) ? 'lift out' : 'lift'} onClick={() => go(`/lift/${l.id}`)}>
              <Icon name={out?.has(l.id) ? 'liftOut' : 'lift'} />
              <span className="lift-words">
                <span className="lift-where">{liftLabel(l)}</span>
                <span className="lift-meta">
                  {out?.has(l.id) ? <strong>✕ Out now</strong> : out ? 'No reported outage' : 'Status unknown'} · {l.id}
                  {l.h && !l.x ? ` · ${l.h[0]} breakdowns in 12 months` : ''}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <p>
        <button className="secondary" onClick={() => go(tripPath({ ...EMPTY_TRIP, stops: [id] }))}>
          <Icon name="trip" size="s" />Plan a trip from here
        </button>
      </p>

      {places === null ? <p role="status">Loading this station's record…</p> : record && file ? (
        <Record record={record} file={file} id={id} />
      ) : (
        <section className="card"><h2>No record</h2><p>The MTA publishes no breakdown figures for these lifts. That does not mean they never break.</p></section>
      )}

      {file && <Nearby file={file} id={id} all={all} out={out} mine={record} />}

      {booked.length > 0 && (
        <section className="card">
          <Icon name="calendar" size="l" />
          <h2>Work already booked</h2>
          <ul className="plain">
            {booked.map((b) => (
              <li key={`${b.lifts[0].id}${b.from.getTime()}`}>
                <strong>{nyWhen(b.from, now)}</strong>{b.until ? ` to ${nyDateTime(b.until)}` : ''}: {b.lifts.map((l) => `${liftLabel(l)} (${l.id})`).join('; ')}.
              </li>
            ))}
          </ul>
          <p className="small">From the MTA's planned outage list. Dates can change.</p>
        </section>
      )}
      <ShareLink label="Share this station" />
    </>
  )
}

function Record({ record, file, id }: { record: StationRecord; file: PlacesFile; id: string }) {
  const rank = useMemo(() => ranking(file), [file])
  const better = rank.filter((r) => r.record.perLift < record.perLift).length
  const share = Math.round((better / Math.max(1, rank.length - 1)) * 100)
  const change = record.breakdowns - record.breakdownsBefore
  return (
    <section className="card">
      <Icon name="wrench" size="l" />
      <h2>{share >= 50 ? `Its lifts break more often than at ${share}% of stations` : `Its lifts break less often than at ${100 - share}% of stations`}</h2>
      <dl className="stats">
        <div><dt>breakdowns in 12 months</dt><dd>{record.breakdowns}</dd></div>
        <div><dt>hours out per lift</dt><dd>{Math.round(record.hoursPerLift)}</dd></div>
        <div><dt>times people were trapped</dt><dd>{record.trapped}</dd></div>
      </dl>
      <Months file={file} id={id} />
      <p>
        {change === 0 ? 'The same number of breakdowns as the year before.' : `${Math.abs(change)} ${change > 0 ? 'more' : 'fewer'} breakdowns than the year before (${record.breakdownsBefore}).`}
      </p>
      <p className="small">
        Across {record.lifts} lift{record.lifts === 1 ? '' : 's'}, from <a href="https://data.ny.gov/d/rc78-7x78">the MTA's monthly figures</a>. Hours out include planned work.
      </p>
    </section>
  )
}

/** Breakdowns in each of 24 months. Hover, tap or arrow through the bars; the table holds every value. */
function Months({ file, id }: { file: PlacesFile; id: string }) {
  const values = file.stations[id].b ?? []
  const [at, setAt] = useState(values.length - 1)
  const top = Math.max(1, ...values)
  const W = 480
  const H = 178
  const base = H - 30
  const step = W / values.length
  const label = (i: number) => monthName(monthAt(file.meta.months[0], i))
  return (
    <figure className="chart months">
      <figcaption>Breakdowns in each month</figcaption>
      <p className="readout-line" aria-hidden="true"><strong>{values[at]}</strong> in {label(at)}</p>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Breakdowns per month from ${label(0)} to ${label(values.length - 1)}. The highest was ${top}. Every value is in the table below.`}>
        <line className="grid" x1={0} x2={W} y1={base} y2={base} />
        {values.map((v, i) => {
          const h = (v / top) * (base - 8)
          return (
            <g key={i} onPointerEnter={() => setAt(i)} onClick={() => setAt(i)}>
              <rect className="hit" x={i * step} y={0} width={step} height={base} />
              {v > 0 && <rect className={i === at ? 'month on' : 'month'} x={i * step + 2} y={base - h} width={step - 4} height={h} rx={3} />}
            </g>
          )
        })}
        <text className="tick" x={2} y={H - 6}>{label(0)}</text>
        <text className="tick" x={W - 2} y={H - 6} textAnchor="end">{label(values.length - 1)}</text>
      </svg>
      <details>
        <summary>See the numbers as a table</summary>
        <table>
          <thead><tr><th scope="col">Month</th><th scope="col">Breakdowns</th><th scope="col">Lift hours out</th></tr></thead>
          <tbody>
            {values.map((v, i) => <tr key={i}><th scope="row">{label(i)}</th><td>{v}</td><td>{file.stations[id].o?.[i]}</td></tr>).reverse()}
          </tbody>
        </table>
      </details>
    </figure>
  )
}

function Nearby({ file, id, all, out, mine }: { file: PlacesFile; id: string; all: Map<string, Station>; out: Set<string> | null; mine: StationRecord | null }) {
  const near = nearby(file, id).flatMap((n) => {
    const station = all.get(n.id)
    return station ? [{ ...n, station, record: recordOf(file, n.id) }] : []
  })
  return (
    <section className="card">
      <Icon name="map" size="l" />
      <h2>Other stations with lifts nearby</h2>
      {near.length === 0 ? <p>None within 1.5 miles.</p> : (
        <ul className="near">
          {near.map(({ station, miles, record }) => {
            const broken = out ? station.lifts.filter((l) => out.has(l.id)).length : null
            return (
              <li key={station.id}>
                <a href={`/station/${station.id}`}>{station.name}</a> <span className="lift-meta">{station.lines.join(' ')}</span>
                <p>
                  {miles.toFixed(1)} miles ·{' '}
                  {broken === null ? 'status unknown' : broken ? <strong className="warn">✕ {broken} of {station.lifts.length} out now</strong> : 'none reported out'}
                  {file.stations[station.id].ada === 2 ? ' · one direction only' : ''}
                </p>
                <p className="lift-meta">
                  {record ? `${Math.round(record.perLift)} breakdowns per lift in 12 months${mine ? `, here ${Math.round(mine.perLift)}` : ''}` : 'No breakdown record published'}
                </p>
              </li>
            )
          })}
        </ul>
      )}
      <p className="small">Distance is a straight line, not a step-free route. Some stations without lifts also have ramps.</p>
    </section>
  )
}

export function StationsScreen({ lifts, live, now }: Omit<Props, 'liveError'>) {
  const places = usePlaces()
  const all = useMemo(() => stationsOf(lifts), [lifts])
  const [best, setBest] = useState(false)
  const [q, setQ] = useState('')
  const rank = useMemo(() => (places && places !== 'missing' ? ranking(places) : []), [places])
  const out = outNow(live, now)
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const rows = (best ? [...rank].reverse() : rank).filter((r) => {
    const name = all.get(r.id)?.name.toLowerCase()
    return name && words.every((w) => name.includes(w))
  })
  const top = rank[0]?.record.perLift ?? 1
  const [more, setMore] = useState(false)
  return (
    <>
      <p className="crumb"><a href="/">← Home</a></p>
      <h1>Which stations can you rely on?</h1>
      <p>Breakdowns per lift in the last 12 months, for every station with a published record.</p>
      {places === 'missing' && <p role="alert">The station records could not be loaded.</p>}
      <div className="switch" role="group" aria-label="Order">
        <button aria-pressed={!best} onClick={() => setBest(false)}>Break most</button>
        <button aria-pressed={best} onClick={() => setBest(true)}>Break least</button>
      </div>
      <label className="field">
        <span>Find a station</span>
        <input type="search" value={q} placeholder="For example Canal St" autoComplete="off" onChange={(e) => setQ(e.target.value)} />
      </label>
      {places && !rows.length && places !== 'missing' && <p role="status">No station with a record matches.</p>}
      <ol className="rank">
        {rows.slice(0, more || words.length ? undefined : 20).map(({ id, record }) => {
          const s = all.get(id)!
          const broken = out ? s.lifts.filter((l) => out.has(l.id)).length : 0
          return (
            <li key={id}>
              <a href={`/station/${id}`}>{s.name}</a> <span className="lift-meta">{s.lines.join(' ')}</span>
              {broken > 0 && <span className="tag">{broken} out now</span>}
              <span className="rank-bar"><span className="track"><span className="bar ours" style={{ width: `${(record.perLift / top) * 100}%` }} /></span><span className="bar-value">{record.perLift < 10 ? record.perLift.toFixed(1) : Math.round(record.perLift)}</span></span>
            </li>
          )
        })}
      </ol>
      {!more && !words.length && rows.length > 20 && <button onClick={() => setMore(true)}>Show all {rows.length} stations</button>}
      <p className="small">
        From <a href="https://data.ny.gov/d/rc78-7x78">the MTA's monthly figures</a>. {places && places !== 'missing' ? Object.keys(places.stations).length - rank.length : 0} stations have no record, because others run their lifts and report no breakdowns.
      </p>
    </>
  )
}
