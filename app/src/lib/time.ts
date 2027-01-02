// Times are stored in UTC and shown in New York time.

const NY = 'America/New_York'

export function nyClock(d: Date): string {
  return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: NY }).format(d)
}

const TEN_MONTHS = 300 * 86_400_000

/** "Mon, Jan 4, 3:10 PM". Dates about 10 months away or more show the year: one lift has been out since October 2024. */
export function nyDateTime(d: Date, now = new Date()): string {
  const far = Math.abs(now.getTime() - d.getTime()) > TEN_MONTHS
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', year: far ? 'numeric' : undefined,
    hour: 'numeric', minute: '2-digit', timeZone: NY,
  }).format(d)
}

/** A clock time, with the day only when it is not today: "3:10 PM", "3:10 PM tomorrow", "Mon, Jan 4, 3:10 PM". */
export function nyWhen(d: Date, now: Date): string {
  const day = (x: Date) => new Intl.DateTimeFormat('en-US', { dateStyle: 'short', timeZone: NY }).format(x)
  if (day(d) === day(now)) return nyClock(d)
  if (day(d) === day(new Date(now.getTime() + 86_400_000))) return `${nyClock(d)} tomorrow`
  return nyDateTime(d, now)
}

export function ago(from: Date, now: Date): string {
  const s = Math.max(0, Math.round((now.getTime() - from.getTime()) / 1000))
  if (s < 60) return `${s} second${s === 1 ? '' : 's'} ago`
  const m = Math.round(s / 60)
  if (m < 60) return `${m} minute${m === 1 ? '' : 's'} ago`
  const h = Math.round(m / 60)
  if (h < 48) return `${h} hour${h === 1 ? '' : 's'} ago`
  return `${Math.round(h / 24)} days ago`
}

export function duration(min: number): string {
  if (min < 60) return `${Math.round(min)} min`
  const h = min / 60
  if (h < 48) return `${Math.round(h * 10) / 10} h`
  return `${Math.round(h / 24)} days`
}
