import { useEffect, useMemo, useState } from 'react'
import { Bars, Calibration } from './Evidence'
import { Icon } from './Icons'
import { CITY_STALE_MIN, type Told, answerFor, bandOf, everywhere, isOld, isPast, percent, returnDay, tally, toldWhen, within } from './lib/cities'
import { type BostonFile, type CitiesFile, type City, type CityOutage, type LiveFile, loadBoston, loadCities } from './lib/data'
import { go } from './lib/nav'
import { ago, duration } from './lib/time'

const num = (n: number) => n.toLocaleString('en-US')
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
const word = (n: number) => WORDS[n] ?? String(n)
/** The operators describe their own lifts in their own language. Screen readers need to know which. */
const SPOKEN: Record<string, string> = { france: 'fr', vienna: 'de', cologne: 'de' }

function useCities() {
  const [file, setFile] = useState<CitiesFile | null | 'missing'>(null)
  useEffect(() => {
    const load = () => loadCities().then(setFile, () => setFile((f) => f ?? 'missing'))
    load()
    const t = setInterval(load, 5 * 60_000)
    return () => clearInterval(t)
  }, [])
  return file
}

const KEY: Record<Told, string> = { none: 'Riders are not told when', rough: 'Only a season or a year', time: 'A day or time is given' }

/** One square for every lift that is out, so the size of the problem is the size of the picture. */
function Squares({ outages }: { outages: CityOutage[] }) {
  const order: Told[] = ['none', 'rough', 'time']
  const sorted = order.flatMap((t) => outages.filter((o) => toldWhen(o) === t).map((o) => ({ id: o.lift, t })))
  return <span className="squares" aria-hidden="true">{sorted.map((x, i) => <i key={`${x.id}${i}`} className={`told-${x.t}`} />)}</span>
}

function toldWords(c: City): string {
  const { out, time, rough, none } = tally([c])
  if (!out) return 'No lift is listed as out.'
  if (none === out) return out === 1 ? 'Riders are not told when it will be back.' : 'Riders are not told when any of them will be back.'
  if (time === out) return 'Every one has a return time.'
  return [time && `${time} with a day or time`, rough && `${rough} with only a season or a year`, none && `${none} with nothing`].filter(Boolean).join(', ') + '.'
}

// ---------- Home: the same problem, everywhere ----------

export function Beyond({ live, lifts, now }: { live: LiveFile | null; lifts: number; now: Date }) {
  const file = useCities()
  if (!file || file === 'missing') return null
  const all = everywhere(file, live, lifts)
  const t = tally(all)
  // With only an old copy to show, it must read as the past and not as today.
  const at = new Date(file.checked_at)
  const old = now.getTime() - at.getTime() > CITY_STALE_MIN * 60_000
  return (
    <section className="band" aria-labelledby="beyond">
      <h2 id="beyond">It is not only New York</h2>
      <p>
        {old && `On ${new Intl.DateTimeFormat('en-US', { dateStyle: 'long' }).format(at)}, `}{num(t.out)} lifts {old ? 'were' : 'are'} out
        in {word(t.systems)} rail systems in {word(t.countries)} {t.countries === 1 ? 'country' : 'countries'}. For {num(t.none)} of them, riders {old ? 'were' : 'are'} not told when.
      </p>
      <Squares outages={all.flatMap((c) => c.outages)} />
      <Key />
      <p><button className="with-icon" onClick={() => go('/cities')}><Icon name="map" size="s" />See every city</button></p>
    </section>
  )
}

const Key = () => (
  <ul className="squares-key">
    {(Object.keys(KEY) as Told[]).map((t) => <li key={t}><i className={`told-${t}`} aria-hidden="true" />{KEY[t]}</li>)}
  </ul>
)

// ---------- /cities ----------

export function CitiesScreen({ live, lifts, now }: { live: LiveFile | null; lifts: number; now: Date }) {
  const file = useCities()
  const [boston, setBoston] = useState<BostonFile | null>(null)
  useEffect(() => {
    loadBoston().then(setBoston, () => setBoston(null))
  }, [])
  const all = useMemo(() => everywhere(file === 'missing' ? null : file, live, lifts), [file, live, lifts])
  const t = tally(all)
  if (file === null) return <><h1>Broken lifts in every city we can check</h1><p role="status">Loading the cities…</p></>
  return (
    <>
      <h1>Broken lifts in every city we can check</h1>
      {file === 'missing' ? (
        <p role="alert" className="warn">We could not load the other cities. Try again in a few minutes.</p>
      ) : (
        <>
          <dl className="stats wide-stats">
            <div><dt>lifts out in {word(t.systems)} rail systems</dt><dd>{num(t.out)}</dd></div>
            <div><dt>where riders are not told when</dt><dd>{num(t.none)}</dd></div>
            <div><dt>{t.countries === 1 ? 'country' : 'countries'}</dt><dd>{t.countries}</dd></div>
          </dl>
          <Age at={file.checked_at} now={now} />
          <Key />
          <ul className="cities">
            {all.map((c) => (
              <li key={c.id}>
                <a href={c.id === 'new-york' ? '/' : `/cities/${c.id}`}>
                  <span className="city-name"><strong>{c.name}</strong><span>{c.country}</span></span>
                  <span className="city-out">
                    <Squares outages={c.outages} />
                    <span>
                      <strong>{c.outages.length} out{c.lifts ? ` of ${num(c.lifts)}` : ''}.</strong> {toldWords(c)}{' '}
                      {c.id === 'new-york' ? 'In our test that time was typically 4 hours off.' : c.basis ? 'We give odds.' : ''}
                      {isOld(c, now) && c.id !== 'new-york' && ` (List from ${ago(new Date(c.checked_at), now)}.)`}
                    </span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </>
      )}

      {boston && <Boston data={boston} />}

      <section className="card" aria-labelledby="who">
        <h2 id="who">Who is waiting at the bottom</h2>
        <dl className="stats">
          <div><dt>people live with a significant disability, 1 in 6 of us</dt><dd>1.3 billion</dd></div>
          <div><dt>people need a wheelchair, at least</dt><dd>80 million</dd></div>
        </dl>
        <p>And anyone with a pram, a suitcase, a bad knee or a broken leg. For them, "out of order" with no time means giving up the trip.</p>
        <p className="small">
          World Health Organization: <a href="https://www.who.int/news-room/fact-sheets/detail/disability-and-health">disability fact sheet</a> and{' '}
          <a href="https://www.ncbi.nlm.nih.gov/books/NBK600090/">wheelchair provision guidelines</a>.
        </p>
      </section>

      {file !== 'missing' && <Joining file={file} />}
      <Credits />
    </>
  )
}

function Age({ at, now }: { at: string; now: Date }) {
  const old = now.getTime() - new Date(at).getTime() > CITY_STALE_MIN * 60_000
  return <p className={old ? 'age bad' : 'age'}>{old ? '⚠ This is an old copy. ' : ''}Lists checked {ago(new Date(at), now)}. We check every 15 minutes.</p>
}

function Boston({ data }: { data: BostonFile }) {
  const last = data.years['2026']
  const t = data.test_2026
  const widest = Math.max(...t.calibration.map((c) => Math.abs(c.said - c.happened)))
  const clock = (h: number) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`
  return (
    <>
      <section className="card" aria-labelledby="boston">
        <h2 id="boston">Does it work outside New York? We tested Boston</h2>
        <p>
          Boston publishes every lift alert since 2019. In 2026 its lifts went out <strong>{num(last.outages)} times</strong> without
          warning, and riders were given a return time for <strong>{num(last.told)}</strong> of them. That is {Math.round((last.told / last.outages) * 100)}%.
        </p>
        <p>
          So we replayed the whole year. For each outage, the odds knew only the 12 months before it. {num(t.riders)} simulated riders asked when
          the lift would be back. {t.answered === t.riders ? 'Every one got an answer' : `${num(t.answered)} got an answer`}, and in every group what we said was
          within {Math.ceil(widest * 100)} points of what happened.
        </p>
        <Calibration bins={t.calibration} checks={t.checks} />
        <p>
          When we said 90% or more, the lift was back {Math.round((t.sure.right / t.sure.said) * 100)}% of the time ({num(t.sure.said)} forecasts).
        </p>
        <p><button onClick={() => go('/cities/boston')}>See Boston's lifts now</button></p>
      </section>
      <section className="card" aria-labelledby="hour">
        <h2 id="hour">The hour it breaks matters most</h2>
        <p>With no time on the sign, the best clue is the clock. A lift that breaks after midnight usually waits for the morning.</p>
        <Bars
          caption="Boston, 2025 and 2026: half of the lifts that broke in these hours were back within"
          rows={data.by_hour.map((h) => ({ name: `${clock(h.from)} to ${clock((h.from + 3) % 24)}`, value: h.half_back_min, text: duration(h.half_back_min), ours: h.from === 0 }))}
        />
        <p className="small">
          Worked out from MBTA alerts to {new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(data.data_to))}. "Back" is when staff closed the alert, which can be a little after the lift was running.
        </p>
      </section>
    </>
  )
}

function Joining({ file }: { file: CitiesFile }) {
  const waiting = file.cities.filter((c) => !c.basis)
  if (!waiting.length) return null
  return (
    <section className="card" aria-labelledby="joining">
      <h2 id="joining">How the next city gets odds</h2>
      <p>
        By itself. We have no past outages for these cities, so we save their lists every 15 minutes. Once we have seen {file.needs} lifts
        break and come back in a city, its odds switch on. Until then we say we do not know.
      </p>
      <ul className="plain">
        {waiting.map((c) => (
          <li key={c.id}>
            <label className="progress">
              <span>{c.name}</span>
              <progress max={file.needs} value={Math.min(c.recorded, file.needs)} />
              <span>{c.recorded} of {file.needs}</span>
            </label>
          </li>
        ))}
      </ul>
    </section>
  )
}

const CREDITS: [string, string, string][] = [
  ['London', 'Powered by TfL Open Data. Contains OS data © Crown copyright and database rights 2016, and Geomni UK Map data © and database rights 2019', 'https://tfl.gov.uk/corporate/terms-and-conditions/transport-data-service'],
  ['Boston', 'Data provided by MassDOT and the MBTA', 'https://www.mbta.com/developers'],
  ['Chicago', 'Data provided by Chicago Transit Authority', 'https://www.transitchicago.com/developers/terms/'],
  ['Philadelphia', "SEPTA's public elevator list", 'https://opendataphilly.org/datasets/septa-elevator-outages/'],
  ['Toronto', 'Contains information licensed under the Open Government Licence, Toronto', 'https://open.toronto.ca/open-data-licence/'],
  ['France', 'SNCF Gares & Connexions, Open Database Licence', 'https://ressources.data.sncf.com/explore/dataset/etat-fonctionnement-elevatique-gare/'],
  ['Vienna', 'Datenquelle: Wiener Linien, CC BY', 'https://www.wienerlinien.at/open-data'],
  ['Cologne', 'KVB, Datenlizenz Deutschland Zero 2.0', 'https://www.offenedaten-koeln.de/dataset/aufzuege-kvb-koeln'],
]

function Credits() {
  return (
    <section className="card" aria-labelledby="credits">
      <h2 id="credits">Where this comes from</h2>
      <p>
        Each operator's own public list, read by us and sent to you from our server. We are not affiliated with any of them. A lift can
        be broken and missing from its list, so these numbers are the least there are. Cities whose list needs an account or a key are not here.
      </p>
      <ul className="small">{CREDITS.map(([city, text, href]) => <li key={city}>{city}: <a href={href}>{text}</a></li>)}</ul>
    </section>
  )
}

// ---------- /cities/boston ----------

export function CityScreen({ id, now }: { id: string; now: Date }) {
  const file = useCities()
  const [q, setQ] = useState('')
  const back = <p className="crumb"><a href="/cities">All cities</a></p>
  if (file === null) return <p role="status">Loading the city…</p>
  const city = file === 'missing' ? undefined : file.cities.find((c) => c.id === id)
  if (file === 'missing' || !city) {
    return <>{back}<h1>No list for this city</h1><p>{file === 'missing' ? 'We could not load the other cities. Try again in a few minutes.' : 'We do not have a list of broken lifts for it.'}</p></>
  }
  const old = isOld(city, now)
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const shown = city.outages.filter((o) => words.every((w) => `${o.station} ${o.where ?? ''}`.toLowerCase().includes(w)))
  const ownOdds = city.basis === 'recording'
  return (
    <>
      {back}
      <h1>{city.name}: lifts out now</h1>
      <Age at={city.checked_at} now={now} />
      <p className="lead">{city.outages.length} out{city.lifts ? ` of ${num(city.lifts)}` : ''}. {toldWords(city)}</p>
      <p>
        {city.basis === 'history' ? (
          <>Our odds come from a year of Boston's own alerts. <a href="/cities">We tested them on all of 2026</a>.</>
        ) : ownOdds ? (
          `These are early odds, from the ${city.recorded} outages we have recorded here ourselves. We have not tested them on this city yet.`
        ) : (
          `We have no odds here yet. We have seen ${city.recorded} lifts break and come back so far and need ${file.needs}.`
        )}
        {old && city.basis ? ' The list is too old now, so we hide the odds.' : ''}
      </p>
      {city.outages.length > 12 && (
        <label className="field"><span>Station</span><input type="search" value={q} autoComplete="off" onChange={(e) => setQ(e.target.value)} /></label>
      )}
      {words.length > 0 && <p role="status" className="hint">{shown.length} of {city.outages.length} lifts match.</p>}
      <ul className="outages">
        {shown.map((o) => <Outage key={o.lift} o={o} city={city} horizons={file.horizons} now={now} old={old} />)}
      </ul>
    </>
  )
}

function Outage({ o, city, horizons, now, old }: { o: CityOutage; city: City; horizons: number[]; now: Date; old: boolean }) {
  const checked = new Date(city.checked_at)
  const from = o.since ?? o.seen
  const minutes = from ? (now.getTime() - new Date(from).getTime()) / 60_000 : null
  return (
    <li className="card">
      <h2>{o.station}</h2>
      {o.where && <p lang={SPOKEN[city.id]}>{o.where}</p>}
      <p>
        {minutes !== null && minutes >= 1 && <>{o.planned ? 'Planned work' : 'Out'} for {o.since ? '' : 'at least '}{duration(minutes)}. </>}
        {o.promised ? (
          <><strong>The operator says {returnDay(o.promised, city.tz)}.</strong>{isPast(o.promised, city.tz, now) && ' That has passed, and it is still listed as out.'}</>
        ) : o.about ? (
          <strong>The operator says only "{o.about}".</strong>
        ) : (
          <strong>The operator does not say when it will be back.</strong>
        )}
      </p>
      {!old && o.odds && (
        <>
          <p className="big">{answerFor(o.odds, horizons, checked, city.tz)}</p>
          <dl className="hours" aria-label="Chance it is back within">
            {o.odds.back.map((c, i) => (
              <div key={horizons[i]} className={bandOf(c)}><dt>{within(horizons[i])}</dt><dd>{percent(c)}</dd></div>
            ))}
          </dl>
          <p className="small">From {o.odds.n} {city.name} lifts that were also out this long, most of which broke at about this one's time of day.</p>
        </>
      )}
      {!old && city.basis && !o.odds && !o.planned && (
        <p className="small">
          {o.since ? 'No odds: it has been out longer than the two weeks we tested.' : 'No odds: it was already out when we began watching, so we do not know how long.'}
        </p>
      )}
    </li>
  )
}
