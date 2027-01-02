import { useEffect, useState } from 'react'
import { type BacktestFile, type ImpactFile, loadBacktest, loadImpact } from './lib/data'
import { duration } from './lib/time'

// The test on 2018 outages the model had never seen (scripts/backtest.py) and the MTA's own yearly
// totals (scripts/then_and_now.py). Every number on this page is read from those two files.

const pct = (a: number, b: number) => Math.round((a / b) * 100)
const num = (n: number) => n.toLocaleString('en-US')
const day = (iso: string) => new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(iso))
const month = (ym: string) => new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${ym}-15`))

export function Evidence() {
  const [test, setTest] = useState<BacktestFile | null>(null)
  const [impact, setImpact] = useState<ImpactFile | null>(null)
  useEffect(() => {
    loadBacktest().then(setTest, () => setTest(null))
    loadImpact().then(setImpact, () => setImpact(null))
  }, [])
  if (!test) return null
  const rely = test.by_horizon['360'].rely
  const waits = test.trips.find((t) => t.reroute === 30)
  return (
    <>
      <section className="card" aria-labelledby="ev-1">
        <h2 id="ev-1">The sign is usually hours out</h2>
        <p>
          We tested Lift Odds on {num(test.tested_on.outages)} real outages from {day(test.tested_on.from)} to {day(test.tested_on.to)}.
          It had learned only from outages before then.
        </p>
        <Bars
          caption="Typical miss when a lift goes out: our 50-50 time against the sign's time"
          rows={[
            { name: 'The sign', value: test.typical_miss_min.sign, text: duration(test.typical_miss_min.sign) },
            { name: 'Lift Odds', value: test.typical_miss_min.liftodds, text: duration(test.typical_miss_min.liftodds), ours: true },
          ]}
        />
        <p>
          {num(test.promise.off_by_over_1h)} of {num(test.promise.n)} signs were wrong by more than an hour. Mostly the lift came back early
          ({num(test.promise.over_1h_early)}), so a rider who trusts the sign plans a long way round a lift that is working.
        </p>
      </section>

      <section className="card" aria-labelledby="ev-2">
        <h2 id="ev-2">"Will it be back in 6 hours?"</h2>
        <Bars
          caption="How often a yes-or-no plan was wrong"
          max={100}
          rows={[
            { name: 'The sign', value: pct(test.by_horizon['360'].wrong.sign, test.by_horizon['360'].n), text: `${pct(test.by_horizon['360'].wrong.sign, test.by_horizon['360'].n)}%` },
            { name: 'Lift Odds', value: pct(test.by_horizon['360'].wrong.liftodds, test.by_horizon['360'].n), text: `${pct(test.by_horizon['360'].wrong.liftodds, test.by_horizon['360'].n)}%`, ours: true },
          ]}
        />
        <p>
          When we say "probably back", people may depend on it. We said it {num(rely.liftodds.said)} times and were
          right <strong>{pct(rely.liftodds.right, rely.liftodds.said)}%</strong> of the time. When the sign said the lift would be back, it was
          right {pct(rely.sign.right, rely.sign.said)}% of the time.
        </p>
      </section>

      <section className="card" aria-labelledby="ev-3">
        <h2 id="ev-3">When we say 70%, does it happen 70% of the time?</h2>
        <Calibration bins={test.calibration} checks={test.tested_on.checks} />
      </section>

      <section className="card" aria-labelledby="ev-4">
        <h2 id="ev-4">Where it does not help</h2>
        {waits && (
          <p>
            Waiting on the platform rarely pays. With another way that costs {waits.reroute} extra minutes, following our advice lost{' '}
            {waits.liftodds.toFixed(1)} minutes on average, and always leaving lost {waits.leave.toFixed(1)}. So if you need the lift now, the
            answer is nearly always GO. The gain is in planning the hours after.
          </p>
        )}
        <p>
          Most of the gain comes from knowing how long repairs really take. A plain average of all past outages is wrong{' '}
          {pct(test.by_horizon['360'].wrong.overall, test.by_horizon['360'].n)}% of the time at 6 hours too. Matching similar outages adds a smaller,
          steady gain: a Brier score of {test.brier.liftodds.score.toFixed(3)} against {test.brier.overall.score.toFixed(3)}, and{' '}
          {test.brier.sign.score.toFixed(3)} for the sign (0 is perfect).
        </p>
        <p>
          These riders are simulated: one arrives every 30 minutes while each lift was out. The outages, promises and return times are real.
        </p>
      </section>

      {impact && (
        <section className="card" aria-labelledby="ev-5">
          <h2 id="ev-5">Does a 2018 recording still hold?</h2>
          <p>
            The MTA's own monthly figures say yes, roughly. Its lifts were out for {impact.then.hours_out_per_outage.toFixed(1)} hours per outage in
            spring 2018 and {impact.now.hours_out_per_outage.toFixed(1)} hours in the 12 months to {month(impact.now.to)}. We switch to our own recording
            as it grows.
          </p>
          <p>
            In those 12 months, {num(impact.now.lifts)} lifts broke down {num(impact.now.breakdowns)} times and trapped
            people {num(impact.now.times_people_trapped)} times.
          </p>
          <p className="small">
            Sources: <a href="https://data.ny.gov/d/rc78-7x78">NY Open Data rc78-7x78</a> (NYC Transit lifts, planned work included) and{' '}
            <a href="https://www.jeremiak.com/blog/mta-elevator-estimated-return/">Jeremia Kimelman's 2018 recording</a>, CC BY 4.0.
          </p>
        </section>
      )}
    </>
  )
}

export function Bars({ caption, rows, max }: { caption: string; max?: number; rows: { name: string; value: number; text: string; ours?: boolean }[] }) {
  const top = max ?? Math.max(...rows.map((r) => r.value))
  return (
    <figure className="chart">
      <figcaption>{caption}</figcaption>
      <dl className="bars">
        {rows.map((r) => (
          <div key={r.name}>
            <dt>{r.name}</dt>
            <dd>
              {/* The track leaves room for the value, so a full bar never pushes it out. */}
              <span className="track"><span className={r.ours ? 'bar ours' : 'bar'} style={{ width: `${(r.value / top) * 100}%` }} /></span>
              <span className="bar-value">{r.text}</span>
            </dd>
          </div>
        ))}
      </dl>
    </figure>
  )
}

/** Each dot is one group of forecasts. On the dashed line, what we said is what happened. */
export function Calibration({ bins, checks }: { bins: BacktestFile['calibration']; checks: number }) {
  const [at, setAt] = useState<number | null>(null)
  const W = 320
  const pad = { l: 44, r: 20, t: 12, b: 40 }
  const size = W - pad.l - pad.r
  const H = size + pad.t + pad.b
  const x = (v: number) => pad.l + v * size
  const y = (v: number) => pad.t + (1 - v) * size
  const ticks = [0, 0.25, 0.5, 0.75, 1]
  const b = at === null ? null : bins[at]
  return (
    <figure className="chart">
      <figcaption>{num(checks)} forecasts in {bins.length} groups. On the dashed line, what we said is exactly what happened.</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Chart of what we said against what happened, for ${bins.length} groups of forecasts. The table below has every value.`}>
        {ticks.map((t) => (
          <g key={t}>
            <line className="grid" x1={x(0)} x2={x(1)} y1={y(t)} y2={y(t)} />
            <text className="tick" x={pad.l - 6} y={y(t) + 4} textAnchor="end">{t * 100}%</text>
            <text className="tick" x={x(t)} y={y(0) + 16} textAnchor="middle">{t * 100}%</text>
          </g>
        ))}
        <line className="ideal" x1={x(0)} y1={y(0)} x2={x(1)} y2={y(1)} />
        <text className="tick" x={x(0.5)} y={H - 6} textAnchor="middle">We said</text>
        <text className="tick" transform={`translate(10 ${y(0.5)}) rotate(-90)`} textAnchor="middle">It happened</text>
        {bins.map((c, i) => (
          <g key={c.bin} onMouseEnter={() => setAt(i)} onMouseLeave={() => setAt(null)} onClick={() => setAt(i)}>
            <circle className="hit" cx={x(c.said)} cy={y(c.happened)} r={14} />
            <circle className={at === i ? 'dot on' : 'dot'} cx={x(c.said)} cy={y(c.happened)} r={at === i ? 7 : 5} />
          </g>
        ))}
      </svg>
      <p className="small readout">
        {b ? `We said ${Math.round(b.said * 100)}%. It happened ${Math.round(b.happened * 100)}% of the time (${num(b.n)} forecasts).` : 'Point at or tap a dot to read it.'}
      </p>
      <details>
        <summary>Show as a table</summary>
        <table>
          <thead>
            <tr><th scope="col">We said, on average</th><th scope="col">It happened</th><th scope="col">Forecasts</th></tr>
          </thead>
          <tbody>
            {bins.map((c) => (
              <tr key={c.bin}>
                <th scope="row">{Math.round(c.said * 100)}%</th>
                <td>{Math.round(c.happened * 100)}%</td>
                <td>{num(c.n)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  )
}
