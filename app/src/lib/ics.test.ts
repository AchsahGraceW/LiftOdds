import { expect, it } from 'vitest'
import { alarmBefore, reminder } from './ics'

const now = new Date('2027-01-04T15:00:00Z')
const at = new Date('2027-01-04T21:30:00Z')
const make = (title = 'Check the lift at 125 St') => reminder({ at, now, title, note: 'Is it back?', url: 'https://example.com/lift/EL144' })

it('is an event at the time the rider needs the lift, in UTC, with an alarm an hour before', () => {
  const lines = make().split('\r\n')
  expect(lines).toContain('DTSTART:20270104T213000Z')
  expect(lines).toContain('TRIGGER:-PT60M')
  expect(lines).toContain('URL:https://example.com/lift/EL144')
  expect(lines.filter((l) => l.startsWith('BEGIN:')).length).toBe(lines.filter((l) => l.startsWith('END:')).length)
})

it('never sets an alarm in the past', () => {
  expect(alarmBefore(at, now)).toBe(60)
  expect(alarmBefore(new Date('2027-01-04T15:40:00Z'), now)).toBe(20)
  expect(alarmBefore(new Date('2027-01-04T15:02:00Z'), now)).toBe(5)
})

it('escapes commas and folds long lines, so calendars accept it', () => {
  const ics = make(`Check, please; ${'a long station name '.repeat(8)}`)
  expect(ics).toContain('SUMMARY:Check\\, please\\; a long')
  expect(ics.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true)
})
