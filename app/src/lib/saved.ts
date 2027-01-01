// Stations the rider keeps on the home page. Stored on their device only.
import { useState } from 'react'
import { loadCache, saveCache } from './data'

export const MAX_SAVED = 6

export function loadSaved(): string[] {
  const ids = loadCache<unknown>('saved')
  return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string').slice(0, MAX_SAVED) : []
}

/** Newest first. At the limit, the oldest one makes room. */
export const toggled = (ids: string[], id: string): string[] => (ids.includes(id) ? ids.filter((x) => x !== id) : [id, ...ids].slice(0, MAX_SAVED))

export function useSaved(): [string[], (id: string) => void] {
  const [ids, setIds] = useState(loadSaved)
  return [
    ids,
    (id) => {
      const next = toggled(ids, id)
      saveCache('saved', next)
      setIds(next)
    },
  ]
}
