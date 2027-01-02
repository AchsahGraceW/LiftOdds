import { useEffect, useState } from 'react'
import { Icon } from './Icons'
import { Beyond } from './Cities'
import { type ImpactFile, type LiveFile, loadImpact } from './lib/data'
import { DAY } from './lib/day'
import { go } from './lib/nav'
import { startOf } from './lib/model'
import { duration, nyClock } from './lib/time'

const SHOTS = [
  { src: 'forecast', to: '/forecast', title: 'The city', text: 'Which lifts will be back, for any time in the next 24 hours.', alt: 'The forecast for 7:30 PM. A lift is probably still out at 1 station, may be back at 1 and is probably back at 1. At 5 stations we cannot say.' },
  { src: 'lift', to: `/replay/${DAY.id}`, title: 'One lift', text: 'The sign beside the real odds, for the hour you need it.', alt: 'The lift page. The sign promises 9:00 PM. Lift Odds gives a 50-50 chance by 4:58 PM and a 9 in 10 chance by 10:53 PM.' },
  { src: 'trip', to: '/trip/153,619/180-240', title: 'A whole trip', text: 'Every lift at your stations, going and coming back.', alt: 'The trip page for 125 St to Bleecker St, with one lift out and the answer Have another way ready.' },
  { src: 'station', to: '/station/98', title: 'A station', text: 'How often its lifts break, and where else you could go.', alt: 'The station page for Flushing Av, with a chart of lift breakdowns in each of the last 24 months.' },
]

const month = (ym: string) => new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${ym}-15`))

export function Showcase({ live, lifts, now }: { live: LiveFile | null; lifts: number; now: Date }) {
  const [impact, setImpact] = useState<ImpactFile | null>(null)
  useEffect(() => {
    loadImpact().then(setImpact, () => setImpact(null))
  }, [])
  const n = (x: number) => x.toLocaleString('en-US')
  return (
    <>
      <RealDay />
      <Beyond live={live} lifts={lifts} now={now} />

      <section className="band" aria-labelledby="inside">
        <h2 id="inside">What you get</h2>
        <ul className="shots">
          {SHOTS.map((s) => (
            <li key={s.src}>
              <a href={s.to}>
                <span className="phone">
                  <img src={`/shots/${s.src}.webp`} width="390" height="760" alt={s.alt} loading="lazy" decoding="async" />
                </span>
                <strong>{s.title}</strong>
                <span>{s.text}</span>
              </a>
            </li>
          ))}
        </ul>
        <p className="small">Real screens with real MTA data. "One lift" is from April 2018, the others from 1 January 2027. Tap one to open it.</p>
      </section>

      {impact && (
        <section className="band" aria-labelledby="why">
          <h2 id="why">Why it matters</h2>
          <dl className="stats">
            <div><dt>lift breakdowns in 12 months</dt><dd>{n(impact.now.breakdowns)}</dd></div>
            <div><dt>times people were trapped</dt><dd>{n(impact.now.times_people_trapped)}</dd></div>
            <div><dt>lifts, run by NYC Transit</dt><dd>{n(impact.now.lifts)}</dd></div>
          </dl>
          <p className="small">
            {month(impact.now.from)} to {month(impact.now.to)}, from <a href="https://data.ny.gov/d/rc78-7x78">the MTA's own monthly figures</a>.
          </p>
        </section>
      )}
    </>
  )
}

/** Drag through a real afternoon and watch the sign, our answer and the lift itself. */
function RealDay() {
  const [min, setMin] = useState(DAY.ask)
  const [playing, setPlaying] = useState(false)
  useEffect(() => {
    if (!playing) return
    const t = setInterval(() => setMin((m) => Math.min(DAY.sign, m + 5)), 60)
    return () => clearInterval(t)
  }, [playing])
  const done = min >= DAY.sign
  if (playing && done) setPlaying(false)

  const clock = (m: number) => nyClock(new Date(startOf(DAY.id).getTime() + m * 60000))
  const back = min >= DAY.back
  const left = (m: number) => `${(m / DAY.sign) * 100}%`
  return (
    <section className="day" aria-labelledby="day">
      <h2 id="day">Watch a real outage</h2>
      <p>47-50 Sts-Rockefeller Center, 16 April 2018. The sign said 9:00 PM.</p>
      <div className={back ? 'day-now in' : 'day-now'}>
        <Icon name={back ? 'lift' : 'liftOut'} size="xl" />
        <div>
          <p className="day-clock">{clock(min)}</p>
          <p className="day-state">{back ? 'The lift is back' : 'The lift is out'}</p>
        </div>
      </div>
      <div className="day-track">
        <span className="day-fill" style={{ width: left(min) }} />
        {back && <span className="day-mark real" style={{ left: left(DAY.back) }} />}
        <span className="day-mark ours" style={{ left: left(DAY.ours) }} />
        <span className="day-mark sign" style={{ left: left(DAY.sign) }} />
        <input
          type="range" min={0} max={DAY.sign} step={1} value={min} aria-label="Time of day" aria-valuetext={`${clock(min)}, ${back ? 'the lift is back' : 'the lift is out'}`}
          onChange={(e) => { setPlaying(false); setMin(Number(e.target.value)) }}
        />
      </div>
      <dl className="day-key">
        <div><dt><i className="ours" />Lift Odds: 50-50 by</dt><dd>{clock(DAY.ours)}</dd></div>
        <div><dt><i className="sign" />The sign</dt><dd>{clock(DAY.sign)}</dd></div>
        <div><dt><i className="real" />It really came back</dt><dd>{back ? clock(DAY.back) : '?'}</dd></div>
      </dl>
      <p className="row">
        <button className="secondary" onClick={() => { if (done) setMin(0); setPlaying(!playing) }}>
          <Icon name={playing ? 'wait' : done ? 'replay' : 'play'} size="s" />
          {playing ? 'Pause' : done ? 'Play again' : 'Play the day'}
        </button>
        <button className="with-icon" onClick={() => go('/replay')}><Icon name="replay" size="s" />Replay a real outage</button>
        <span role="status">{back && !playing ? `The sign was ${duration(DAY.sign - DAY.back)} out. We were ${duration(DAY.ours - DAY.back)} out.` : ''}</span>
      </p>
      <p className="small">
        One outage we did well on. Over 1,169 outages the sign typically missed by 4 hours and we missed by 1.3. <a href="/scorecard">See our misses too</a>
      </p>
    </section>
  )
}
