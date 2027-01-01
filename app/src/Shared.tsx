import { useState } from 'react'
import { Icon } from './Icons'
import { STALE_AFTER_MIN } from './lib/decide'
import { ago } from './lib/time'

export function DataAge({ checked, now, error }: { checked: Date | null; now: Date; error?: boolean }) {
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

/** Train names as plain badges. Our own style: we do not use the MTA's route symbols. */
export function Lines({ of }: { of: string[] }) {
  return (
    <span className="lines">
      {of.map((x) => (
        <span key={x}>
          <b>{x}</b>{' '}
        </span>
      ))}
    </span>
  )
}

export function ShareLink({ label = 'Share this answer' }: { label?: string }) {
  const [copied, setCopied] = useState(false)
  const url = location.href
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
        <Icon name="share" size="s" />
        {label}
      </button>
      {copied && <span role="status"> Link copied.</span>}
    </p>
  )
}
