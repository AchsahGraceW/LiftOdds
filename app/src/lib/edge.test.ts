import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

// The two small functions that run on CloudFront, in front of our public data files. We run the same code AWS runs.
const template = readFileSync('../infra/template.yaml', 'utf8').replace(/\r\n/g, '\n')
const [onlyOurFiles, readable] = [...template.matchAll(/FunctionCode: \|\n([\s\S]*?)\n\n/g)].map(
  (m) => new Function(`${m[1]}; return handler`)() as (event: unknown) => { statusCode?: number; headers?: unknown },
)
const ask = (uri: string) => onlyOurFiles({ request: { uri } }).statusCode ?? 'let through'

test('the six public files are let through', () => {
  for (const f of ['live', 'status', 'odds', 'history', 'scorecard', 'cities']) expect(ask(`/${f}.json`)).toBe('let through')
})

test('every other address is a 404 that never reaches our storage', () => {
  for (const uri of ['/', '/raw/2027/01/02/x.json.gz', '/state/polls.json.gz', '/cities/recording.json', '/live.json/', '/LIVE.json', '/made-up.json'])
    expect(ask(uri)).toBe(404)
})

test('every reply says any website may read it, and keeps its other headers', () => {
  const response = { headers: { 'cache-control': { value: 'public, max-age=30' } } }
  expect(readable({ response }).headers).toEqual({
    'cache-control': { value: 'public, max-age=30' },
    'access-control-allow-origin': { value: '*' },
  })
})
