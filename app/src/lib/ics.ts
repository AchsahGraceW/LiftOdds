// "Remind me to check": a calendar event the rider saves on their own device. No account, no push
// service and nothing sent to us, and it works on any phone with a calendar.

const stamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, '')
const text = (s: string) => s.replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n')

/** Lines over 75 bytes must be folded (RFC 5545, 3.1). */
function fold(line: string): string {
  const out: string[] = []
  let part = ''
  let bytes = 0
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length
    if (bytes + n > 73) {
      out.push(part)
      part = ''
      bytes = 0
    }
    part += ch
    bytes += n
  }
  return [...out, part].join('\r\n ')
}

/** How long before the rider needs the lift: an hour, or half the time left if that is sooner. */
export const alarmBefore = (at: Date, now: Date): number => Math.max(5, Math.min(60, Math.round((at.getTime() - now.getTime()) / 120000)))

export function reminder(x: { at: Date; now: Date; title: string; note: string; url: string }): string {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Lift Odds//EN',
    'BEGIN:VEVENT',
    `UID:${x.at.getTime()}-${[...x.url].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)}@lift-odds`,
    `DTSTAMP:${stamp(x.now)}`,
    `DTSTART:${stamp(x.at)}`,
    `DTEND:${stamp(new Date(x.at.getTime() + 15 * 60000))}`,
    `SUMMARY:${text(x.title)}`,
    `DESCRIPTION:${text(`${x.note}\n${x.url}`)}`,
    `URL:${x.url}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${text(x.title)}`,
    `TRIGGER:-PT${alarmBefore(x.at, x.now)}M`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].map(fold).join('\r\n')
}
