import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon, type IconName } from './Icons'
import { DataAge, Lines, ShareLink } from './Shared'
import { type LiftRow, type LiveFile, type OddsFile, liftLabel, saveCache } from './lib/data'
import type { Row } from './lib/model'
import { go } from './lib/nav'
import { type Station, stationsOf } from './lib/places'
import { loadSaved } from './lib/saved'
import { nyDateTime, nyWhen } from './lib/time'
import { Remind } from './Tools'
import { type Leg, type Trip, type TripView, type Trouble, MAX_STOPS, bookedAhead, breakdowns, checkTrip, tripPath } from './lib/trip'

const GO: { min: number; label: string; icon: IconName }[] = [
  { min: 0, label: 'Now', icon: 'now' },
  { min: 60, label: 'In 1 hour', icon: 'hour1' },
  { min: 180, label: 'In 3 hours', icon: 'hour3' },
  { min: 360, label: 'In 6 hours', icon: 'hour6' },
  { min: 1440, label: 'This time tomorrow', icon: 'tomorrow' },
]
const STAY: { min: number | null; label: string; icon: IconName }[] = [
  { min: null, label: 'Not coming back', icon: 'oneWay' },
  { min: 120, label: '2 hours later', icon: 'back' },
  { min: 240, label: '4 hours later', icon: 'back' },
  { min: 480, label: '8 hours later', icon: 'back' },
]

export function TripScreen(props: {
  trip: Trip
  lifts: LiftRow[]
  live: LiveFile | null
  odds: OddsFile | null
  baseline: Row[] | null
  now: Date
  liveError: boolean
}) {
  const { trip, lifts, live, odds, baseline, now } = props
  const stops = useMemo(() => stationsOf(lifts), [lifts])
  const chosen = trip.stops.map((id) => stops.get(id)).filter((s) => s !== undefined)
  const [q, setQ] = useState('')
  const search = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (trip.stops.length) saveCache('trip', trip)
  }, [trip])

  // replace, not push: the Back button should leave the page, not undo each tap.
  const change = (t: Partial<Trip>) => go(tripPath({ ...trip, ...t }), { replace: true })

  const quick = loadSaved().flatMap((id) => (trip.stops.includes(id) ? [] : (stops.get(id) ?? [])))
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const found = words.length
    ? [...stops.values()].filter((s) => !trip.stops.includes(s.id) && words.every((w) => s.name.toLowerCase().includes(w))).slice(0, 8)
    : []

  return (
    <>
      <p className="crumb">
        <a href="/">← Stations</a>
      </p>
      <h1>Check my trip</h1>
      <p>One broken lift can end a trip, or stop you getting home. Add the stations where you get on, change and get off.</p>
      <DataAge checked={live ? new Date(live.checked_at) : null} now={now} error={props.liveError} />

      {chosen.length > 0 && (
        <ol className="stops" aria-label="Stations on your trip">
          {chosen.map((s) => (
            <li key={s.id}>
              <Icon name="platform" />
              <span className="lift-words">
                <span className="lift-where">{s.name}</span>
                <Lines of={s.lines} />
              </span>
              <button aria-label={`Remove ${s.name}`} onClick={() => { change({ stops: trip.stops.filter((c) => c !== s.id) }); search.current?.focus() }}>
                <Icon name="remove" size="s" />
              </button>
            </li>
          ))}
        </ol>
      )}

      {trip.stops.length < MAX_STOPS && (
        <>
          <label className="field">
            <span>{chosen.length ? 'Add another station' : 'First station'}</span>
            <input ref={search} type="search" value={q} placeholder="Search, for example 125 St" autoComplete="off" onChange={(e) => setQ(e.target.value)} />
          </label>
          {words.length > 0 && found.length === 0 && (
            <p role="status">No station with a lift matches. Our map only has stations with lifts, so a missing one may have stairs only.</p>
          )}
          {!words.length && quick.length > 0 && (
            <p className="row">
              <span>My stations:</span>
              {quick.map((s) => <button key={s.id} onClick={() => change({ stops: [...trip.stops, s.id] })}>+ {s.name}</button>)}
            </p>
          )}
          <ul className="lifts" aria-label="Matching stations">
            {found.map((s) => (
              <li key={s.id}>
                <button className="lift" onClick={() => { change({ stops: [...trip.stops, s.id] }); setQ(''); search.current?.focus() }}>
                  <Icon name="plus" />
                  <span className="lift-words">
                    <span className="lift-where">Add {s.name}</span>{' '}
                    <Lines of={s.lines} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {chosen.length > 0 && (
        <>
          <fieldset className="choices">
            <legend>When do you go?</legend>
            {GO.map((c) => (
              <button key={c.min} aria-pressed={trip.goInMin === c.min} onClick={() => change({ goInMin: c.min })}><Icon name={c.icon} />{c.label}</button>
            ))}
          </fieldset>
          <fieldset className="choices">
            <legend>When do you come back?</legend>
            {STAY.map((c) => (
              <button key={c.label} aria-pressed={trip.stayMin === c.min} onClick={() => change({ stayMin: c.min })}><Icon name={c.icon} />{c.label}</button>
            ))}
          </fieldset>
          <Result {...{ trip, lifts, live, odds, baseline, now }} stops={chosen} change={change} />
          <ShareLink label="Share this trip" />
        </>
      )}
    </>
  )
}

const HEADS: Record<TripView['overall'], { icon: IconName; cls: string; head: string; body: string }> = {
  clear: { icon: 'check', cls: 'rely', head: 'No lift reported out', body: 'The MTA lists no outage at your stations for these times. A lift can still break, so check again before you leave.' },
  rely: { icon: 'check', cls: 'rely', head: 'Probably fine', body: 'A lift is out now, but it will probably be back when you need it. Check again before you leave.' },
  maybe: { icon: 'close', cls: 'maybe', head: 'Have another way ready', body: 'A lift you may need could still be out.' },
  unknown: { icon: 'info', cls: 'none', head: 'We cannot say', body: 'A lift is out and too few past outages are like it. We only have the MTA promise.' },
  unlikely: { icon: 'detour', cls: 'unlikely', head: 'Plan another way', body: 'A lift at your stations is out, or will probably be out, when you need it.' },
}

function Result(props: {
  trip: Trip
  lifts: LiftRow[]
  live: LiveFile | null
  odds: OddsFile | null
  baseline: Row[] | null
  now: Date
  stops: Station[]
  change: (t: Partial<Trip>) => void
}) {
  const { trip, lifts, live, odds, baseline, now, stops, change } = props
  const v = useMemo(() => checkTrip({ trip, lifts, live, odds, baseline, now }), [trip, lifts, live, odds, baseline, now])
  const booked = useMemo(() => bookedAhead(trip.stops, lifts, live, now), [trip.stops, lifts, live, now])
  if (!baseline) return <p role="status">Checking your lifts…</p>
  const h = HEADS[v.overall]
  const toggle = (id: string) => change({ skip: trip.skip.includes(id) ? trip.skip.filter((s) => s !== id) : [...trip.skip, id] })
  return (
    <>
      <section className={`verdict ${v.stale ? 'none' : h.cls}`} aria-labelledby="trip-head">
        <Icon name={v.stale ? 'warn' : h.icon} size="xl" />
        <div aria-live="polite">
          <p id="trip-head" className="verdict-word">
            {v.stale ? 'No answer' : h.head}
          </p>
          <p className="verdict-body">{v.stale ? 'Our data is too old to advise you. Check again before you travel.' : h.body}</p>
        </div>
        {v.troubles.map((t) => <TroubleCard key={t.lift.id} t={t} now={now} toggle={() => toggle(t.lift.id)} />)}
        {!v.stale && trip.goInMin > 0 && (
          <Remind
            at={new Date(now.getTime() + trip.goInMin * 60000)} now={now} path={tripPath({ ...trip, goInMin: trip.goInMin > 60 ? 60 : 0 })}
            title="Check your lifts before you leave" note={`Stations: ${stops.map((s) => s.name).join(', ')}.`}
          />
        )}
      </section>

      {booked.length > 0 && (
        <section className="card">
          <Icon name="calendar" size="l" />
          <h2>Work already booked at your stations</h2>
          <ul className="plain">
            {booked.map((b) => (
              <li key={`${b.lifts[0].id}${b.from.getTime()}`}>
                <strong>{nyDateTime(b.from)}</strong>
                {b.until ? ` to ${nyDateTime(b.until)}` : ''}: {b.lifts[0].s}, {b.lifts.map((l) => `${liftLabel(l)} (${l.id})`).join('; ')}.
              </li>
            ))}
          </ul>
          <p className="small">From the MTA's planned outage list. Dates can change.</p>
        </section>
      )}

      <section className="card">
        <Icon name="wrench" size="l" />
        <h2>How often these lifts break</h2>
        <ul className="plain">
          {stops.map((s) => {
            const b = breakdowns(s.lifts)
            return (
              <li key={s.id}>
                <a href={`/station/${s.id}`}>{s.name}</a>:{' '}
                {b.lifts ? `${b.total} breakdowns in the last 12 months across ${b.lifts} lift${b.lifts === 1 ? '' : 's'}.` : 'no history published.'}
                {b.lifts > 1 && b.worst && <> Breaks most: <a href={`/lift/${b.worst.id}`}>{liftLabel(b.worst)}</a>, {b.worst.h![0]} times.</>}
              </li>
            )
          })}
        </ul>
        <p className="small">From the MTA's monthly lift history. You may not need every lift at a station.</p>
      </section>
    </>
  )
}

function TroubleCard({ t, now, toggle }: { t: Trouble; now: Date; toggle: () => void }) {
  return (
    <div className={t.skipped ? 'trouble skipped' : 'trouble'}>
      <h2>
        {t.lift.s}: {liftLabel(t.lift)}
      </h2>
      <p className="lift-meta">
        <Lines of={t.lift.l} /> {t.lift.id} · {t.outage ? <strong>✕ Out now</strong> : 'Working now'}
        {t.outage?.promised ? `, sign says back ${nyWhen(new Date(t.outage.promised), now)}` : ''}
      </p>
      {!t.skipped && (
        <ul className="plain">
          {t.legs.map((l) => (
            <li key={l.way}>
              <strong>{l.way === 'there' ? 'Going' : 'Coming back'}, {nyWhen(l.at, now)}:</strong> {legText(l, now)}
            </li>
          ))}
        </ul>
      )}
      <p className="row">
        <a href={`/lift/${t.lift.id}`} aria-label={`The other way around ${t.lift.id}`}>See the other way</a>
        <button aria-pressed={t.skipped} onClick={toggle}>
          {t.skipped ? '✓ ' : ''}I don't use this lift<span className="sr-only"> {t.lift.id}</span>
        </button>
      </p>
    </div>
  )
}

function legText(l: Leg, now: Date): string {
  if (l.booked) return `planned work is booked${l.booked.promised ? ` until ${nyWhen(new Date(l.booked.promised), now)}` : ''}.`
  if (!l.plan) return 'no outage reported for this time.'
  if (l.at.getTime() <= now.getTime()) return 'it is out.'
  if (l.plan.block?.kind === 'planned_work') return l.plan.signSaysBack ? 'planned work should be over, but schedules slip.' : 'planned work will still be going on.'
  if (l.plan.chance === null) return 'too few similar outages to give odds.'
  return `${Math.round(l.plan.chance * 100)}% chance it is back.`
}
