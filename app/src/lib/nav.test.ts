import { expect, it } from 'vitest'
import { fromOldLink } from './nav'

it('turns an old # link into its clean address', () => {
  expect(fromOldLink('#/trip/153,167/180-240')).toBe('/trip/153,167/180-240')
  expect(fromOldLink('#/')).toBe('/')
  expect(fromOldLink('#main')).toBeNull()
  expect(fromOldLink('')).toBeNull()
})
