// Small things a rider can do with an answer: pick the exact time, get reminded, ask for help.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from './Icons'
import { type LiftRow, liftLabel } from './lib/data'
import { steps } from './lib/forecast'
import { alarmBefore, reminder } from './lib/ics'
import { duration, nyClock, nyWhen } from './lib/time'
import { type Band, type Look, bandAt } from './lib/verdict'

const BAND_WORDS: Record<Band, string> = { rely: 'probably back', maybe: 'maybe back', unlikely: 'plan another way' }

/** The next 24 hours as one coloured bar. Drag to the moment you need the lift. */
export function TimeBar({ look: l, now, at, onPick, real }: { look: Look; now: Date; at: Date; onPick: (at: Date) => void; real: Date | null }) {
  const times = useMemo(() => steps(now, 15), [now])
  const bands = useMemo(() => times.map((t) => bandAt(l, now, t).band ?? 'unlikely'), [times, l, now])
  const last = times.length - 1
  const end = times[last].getTime()
  const place = (d: Date) => ((d.getTime() - now.getTime()) / (end - now.getTime())) * 100
  const value = times.reduce((best, t, i) => (Math.abs(t.getTime() - at.getTime()) < Math.abs(times[best].getTime() - at.getTime()) ? i : best), 0)
  // One block of colour for each run of the same answer.
  const runs = bands.reduce<{ band: Band; from: number; to: number }[]>((r, band, i) => {
    const prev = r.at(-1)
    if (prev?.band === band) prev.to = i + 1
    else r.push({ band, from: i, to: i + 1 })
    return r
  }, [])
  const signIn = l.promised && l.promised > now && l.promised.getTime() <= end
  return (
    <div className="timebar">
      <p className="timebar-head">Or drag to the exact time: <strong>{value === 0 ? 'now' : nyWhen(at, now)}</strong></p>
      <div className="timebar-track">
        {runs.map((r) => <span key={r.from} className={`timebar-run ${r.band}`} style={{ left: `${(r.from / (last + 1)) * 100}%`, width: `${((r.to - r.from) / (last + 1)) * 100}%` }} />)}
        {signIn && <Mark at={place(l.promised!)} label="Sign" />}
        {real && real.getTime() <= end && <Mark at={place(real)} label="Really back" real />}
        <input
          type="range" className="slider" min={0} max={last} step={1} value={value}
          aria-label="When you need the lift" aria-valuetext={`${value === 0 ? 'Now' : nyWhen(times[value], now)}, ${BAND_WORDS[bands[value]]}`}
          onChange={(e) => onPick(times[Number(e.target.value)])}
        />
      </div>
      <p className="slider-ends" aria-hidden="true">{[0, 0.25, 0.5, 0.75, 1].map((f) => <span key={f}>{f === 0 ? 'Now' : nyClock(times[Math.round(f * last)])}</span>)}</p>
      <ul className="timebar-key">
        {runs.map((r) => (
          <li key={r.from} className={r.band}>
            <Icon name={r.band === 'rely' ? 'check' : r.band === 'maybe' ? 'close' : 'remove'} size="s" />
            {r.from === 0 ? 'From now' : `From ${nyWhen(times[r.from], now)}`}: {BAND_WORDS[r.band]}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** A line across the bar. Near either end its label grows inwards, so it is never cut off. */
function Mark({ at, label, real }: { at: number; label: string; real?: boolean }) {
  const side = at < 12 ? ' start' : at > 88 ? ' end' : ''
  return <span className={`timebar-mark${real ? ' real' : ''}${side}`} style={{ left: `${at}%` }}><i>{label}</i></span>
}

/** A calendar event with an alarm, saved on the rider's own device. Nothing is sent to us. */
export function Remind({ at, now, title, note, path }: { at: Date; now: Date; title: string; note: string; path: string }) {
  const [done, setDone] = useState(false)
  const before = alarmBefore(at, now)
  const save = () => {
    const url = URL.createObjectURL(new Blob([reminder({ at, now, title, note, url: location.origin + path })], { type: 'text/calendar' }))
    Object.assign(document.createElement('a'), { href: url, download: 'lift-odds-reminder.ics' }).click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
    setDone(true)
  }
  return (
    <p className="row">
      <button className="with-icon" onClick={save}><Icon name="calendar" size="s" />Remind me to check</button>
      <span className="small" role="status">
        {done ? 'Open the file to add it to your calendar.' : `Adds a calendar alarm ${duration(before)} before. Nothing is sent to us.`}
      </span>
    </p>
  )
}

/** A voice that runs on the device. Some browsers also list voices that send the words to a server. */
function useLocalVoice(lang: string): SpeechSynthesisVoice | null {
  const [voice, setVoice] = useState<SpeechSynthesisVoice | null>(null)
  useEffect(() => {
    if (!('speechSynthesis' in window)) return
    const pick = () => setVoice(speechSynthesis.getVoices().find((v) => v.localService && v.lang.startsWith(lang)) ?? null)
    pick()
    speechSynthesis.addEventListener('voiceschanged', pick)
    return () => {
      speechSynthesis.removeEventListener('voiceschanged', pick)
      speechSynthesis.cancel()
    }
  }, [lang])
  return voice
}

/** What the card says, in the language the station staff speak. */
const STAFF = {
  en: { stairs: 'I cannot use the stairs.', broken: 'This lift is not working:', ask: 'Please help me find a step-free way.', hello: 'Hello.' },
  fr: { stairs: 'Je ne peux pas prendre les escaliers.', broken: 'Cet ascenseur est en panne\u00a0:', ask: 'Pouvez-vous m’aider à trouver un chemin sans marches\u00a0?', hello: 'Bonjour.' },
  de: { stairs: 'Ich kann keine Treppen steigen.', broken: 'Dieser Aufzug ist außer Betrieb:', ask: 'Bitte helfen Sie mir, einen Weg ohne Stufen zu finden.', hello: 'Guten Tag.' },
}
export type StaffLang = keyof typeof STAFF

/** Big words to hold up to station staff: for a noisy platform, or a rider who cannot easily speak. */
export function StaffDialog({ station, where, id, position, lang = 'en', onClose }: {
  station: string; where?: string; id?: string; position?: string | null; lang?: StaffLang; onClose: () => void
}) {
  const box = useRef<HTMLDialogElement>(null)
  const voice = useLocalVoice(lang)
  const t = STAFF[lang]
  useEffect(() => {
    box.current?.showModal()
  }, [])
  const say = () => {
    const words = new SpeechSynthesisUtterance([t.hello, t.stairs, t.broken, `${station}${where ? `, ${where}` : ''}.`, position && `I am on the ${position}.`, t.ask].filter(Boolean).join(' '))
    words.voice = voice
    words.lang = voice?.lang ?? lang
    speechSynthesis.cancel()
    speechSynthesis.speak(words)
  }
  return (
    <dialog ref={box} className="staff" aria-labelledby="staff-head" onClose={onClose}>
      <div lang={lang}>
        <p id="staff-head" className="staff-big">{t.stairs}</p>
        <p>{t.broken}</p>
        <p className="staff-lift">{where || station}<span>{[where && station, id && `lift ${id}`].filter(Boolean).join(', ')}</span></p>
        {position && <p>I am on the <strong>{position}</strong>.</p>}
        <p className="staff-ask">{t.ask}</p>
      </div>
      {lang !== 'en' && <p className="staff-en">In English: {STAFF.en.stairs} {STAFF.en.broken.replace(':', '.')} {STAFF.en.ask}</p>}
      <div className="row">
        {voice && <button onClick={say}>Say it aloud</button>}
        <button onClick={() => box.current?.close()}>Close</button>
      </div>
    </dialog>
  )
}

export function StaffCard({ lift, position }: { lift: LiftRow; position: string | null }) {
  const [open, setOpen] = useState(false)
  return (
    <section className="card">
      <Icon name="talk" size="l" />
      <h2>Need help at the station?</h2>
      <p>Show staff your screen. It says what is wrong in large words.</p>
      <button className="secondary" onClick={() => setOpen(true)}>Show a card to station staff</button>
      {open && <StaffDialog station={lift.s} where={liftLabel(lift)} id={lift.id} position={position} onClose={() => setOpen(false)} />}
    </section>
  )
}
