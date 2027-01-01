import { afterEach, describe, expect, it, vi } from 'vitest'
import { liftLabel, loadLive } from './data'

afterEach(() => vi.unstubAllGlobals())

describe('loading data', () => {
  it('treats an HTML fallback page as a missing file, not as data', async () => {
    vi.stubGlobal('fetch', async () => new Response('<!doctype html><html></html>', { status: 200 }))
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined })
    await expect(loadLive()).rejects.toThrow(/not JSON/)
  })

  it('uses the last saved copy when the network fails', async () => {
    const saved = { checked_at: '2027-01-05T19:00:00Z', out_now: [], planned: [] }
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('offline')
    })
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ savedAt: 1, data: saved }), setItem: () => undefined })
    await expect(loadLive()).resolves.toEqual(saved)
  })
})

describe('labels', () => {
  it('names lifts by where they go, not by ID', () => {
    expect(liftLabel({ id: 'EL143', c: '153', s: '125 St', l: ['A'], a: 'mezzanine', b: 'platform:downtown', t: '' })).toBe(
      'Mezzanine to Downtown platform',
    )
  })

  it('falls back to MTA text for unparsed lifts', () => {
    expect(liftLabel({ id: 'X', c: '1', s: 'S', l: [], a: null, b: null, t: 'Bus terminal to subway', u: 1 })).toBe('Bus terminal to subway')
  })
})
