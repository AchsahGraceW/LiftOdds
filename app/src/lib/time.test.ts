import { expect, test } from 'vitest'
import { nyDateTime, nyWhen } from './time'

const now = new Date('2027-01-02T13:14:00Z')

test('a lift out for years shows the year, so it does not look recent', () => {
  expect(nyDateTime(new Date('2024-10-28T10:26:00Z'), now)).toMatch(/^Mon, Oct 28, 2024, 6:26\sAM$/)
})

test('nearby dates stay short, even across New Year', () => {
  expect(nyDateTime(new Date('2026-12-26T22:50:00Z'), now)).toMatch(/^Sat, Dec 26, 5:50\sPM$/)
  expect(nyWhen(new Date('2027-01-05T04:00:00Z'), now)).toMatch(/^Mon, Jan 4, 11:00\sPM$/)
})

test('a replay of a 2018 outage is judged against its own day, not today', () => {
  expect(nyWhen(new Date('2018-03-05T20:00:00Z'), new Date('2018-03-01T20:00:00Z'))).toMatch(/^Mon, Mar 5, 3:00\sPM$/)
})
