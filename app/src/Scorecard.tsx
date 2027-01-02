import { useEffect, useState } from 'react'
import { type HistoryRecord, type ScorecardFile, loadHistory, loadScorecard } from './lib/data'
import { Evidence } from './Evidence'
import { duration, nyDateTime } from './lib/time'

const METHOD_NAMES = { liftodds: 'Lift Odds', sign: 'Trust the sign', overall: 'Overall average' } as const

export function Scorecard() {
  const [card, setCard] = useState<ScorecardFile | null | 'missing'>(null)
  useEffect(() => {
    loadScorecard().then(setCard, () => setCard('missing'))
  }, [])

  if (card === null) return <p role="status">Loading the scorecard…</p>
  return (
    <>
      <h1>Scorecard: how often our odds were right</h1>
      <Evidence />
      <h2>Live forecasts since December 2026</h2>
      <p>
        For every lift that goes out, we work out the chance it is back within 1, 3 and 6 hours and by the promised time,
        using only what was known at the moment it broke. A job saves new forecasts every 3 hours and never changes a saved
        one. Then we check what happened, including when we were wrong.
      </p>
      {card === 'missing' || card.n === 0 ? (
        <section className="card">
          <p className="big">No forecasts have been checked yet.</p>
          <p>
            A forecast is scored once its time has passed. This part fills in by itself every 3 hours. We will not show
            numbers we do not have.
          </p>
        </section>
      ) : (
        <ScorecardBody card={card} />
      )}
    </>
  )
}

function ScorecardBody({ card }: { card: ScorecardFile }) {
  const lo = card.methods.liftodds
  const headline = card.calibration
    .filter((c) => c.n >= 5)
    .sort((a, b) => b.n - a.n)[0]
  return (
    <>
      {headline && (
        <p className="big">
          When we said about {Math.round(headline.said * 100)}%, it happened {Math.round(headline.happened * 100)}% of the time (
          {headline.n} forecasts).
        </p>
      )}
      <section className="card">
        <h2>Compared with simpler methods</h2>
        <p className="small">Brier score: the average of (our chance minus what happened) squared. Lower is better.</p>
        <table>
          <thead>
            <tr><th scope="col">Method</th><th scope="col">Forecasts</th><th scope="col">Brier score</th></tr>
          </thead>
          <tbody>
            {(Object.keys(METHOD_NAMES) as (keyof typeof METHOD_NAMES)[]).map((m) => (
              <tr key={m}>
                <th scope="row">{METHOD_NAMES[m]}</th>
                <td>{card.methods[m]?.n ?? 0}</td>
                <td>{card.methods[m]?.brier.toFixed(3) ?? 'n/a'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {lo && (
          <p>
            {card.beats_baselines
              ? 'Lift Odds scores better than both simpler methods so far.'
              : 'Lift Odds does not beat both simpler methods yet. We say so here rather than hide it, and will simplify the method if it stays that way.'}
          </p>
        )}
      </section>
      {card.calibration.length > 0 && (
        <section className="card">
          <h2>What we said and what happened</h2>
          <table>
            <thead>
              <tr><th scope="col">We said</th><th scope="col">Forecasts</th><th scope="col">Average said</th><th scope="col">Happened</th></tr>
            </thead>
            <tbody>
              {card.calibration.map((c) => (
                <tr key={c.bin}>
                  <th scope="row">{c.bin}</th>
                  <td>{c.n}</td>
                  <td>{Math.round(c.said * 100)}%</td>
                  <td>{Math.round(c.happened * 100)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      <section className="card">
        <h2>The last {card.last20.length} checked forecasts</h2>
        <ul className="plain">
          {card.last20.map((f) => (
            <li key={f.id}>
              {nyDateTime(new Date(f.made_at))}, {f.id.split('@')[0]}, back {f.horizon === 'promised' ? 'by the promised time' : `within ${f.horizon}`}:
              we said {f.said === null ? 'nothing' : `${Math.round(f.said * 100)}%`}.{' '}
              <strong>{f.happened ? '✓ It was back.' : '✕ It was not.'}</strong>
            </li>
          ))}
        </ul>
      </section>
      <section className="card">
        <h2>What is left out</h2>
        <p>
          {card.recording?.hours ?? '?'} hours of recording, {card.recording?.failed ?? 0} checks missed
          {card.recording?.failed_kinds && Object.keys(card.recording.failed_kinds).length
            ? ` (${Object.entries(card.recording.failed_kinds).map(([k, v]) => `${v} ${k}`).join(', ')})`
            : ''}
          . Excluded: {card.excluded?.planned_work ?? 0} planned-work outages (they follow a schedule, not a repair) and{' '}
          {card.excluded?.end_uncertain ?? 0} outages that ended during a gap in our recording.
        </p>
        <p className="small">Method version {card.model_version}. Scores from different versions are never mixed.</p>
      </section>
    </>
  )
}

export function LiftHistory({ liftId }: { liftId: string }) {
  const [rows, setRows] = useState<HistoryRecord[] | null>(null)
  useEffect(() => {
    loadHistory().then((h) => setRows(h.outages.filter((o) => o.lift === liftId)), () => setRows([]))
  }, [liftId])
  if (rows === null) return null
  return (
    <section className="card">
      <h2>Outages we recorded for this lift</h2>
      {rows.length === 0 ? (
        <p>None yet in our recording.</p>
      ) : (
        <ul className="plain">
          {rows.slice(-10).reverse().map((o) => (
            <li key={o.id}>
              {nyDateTime(new Date(o.start))}, {o.reason}. First promise:{' '}
              {o.promises[0]?.[1] ? nyDateTime(new Date(o.promises[0][1])) : 'none'}
              {o.changes ? `, changed ${o.changes} time${o.changes === 1 ? '' : 's'}` : ''}.{' '}
              {o.ended ? (
                <>
                  Back after {duration(o.minutes)}
                  {o.first_error_min !== undefined &&
                    (o.first_error_min > 0 ? `, ${duration(o.first_error_min)} later than first promised` : `, ${duration(-o.first_error_min)} early`)}
                  {!o.end_certain && ' (end time uncertain: gap in our recording)'}.
                </>
              ) : (
                <>Still out after {duration(o.minutes)}.</>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
