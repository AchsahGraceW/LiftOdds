// Runs the real migration in a real Postgres (PGlite, in this process: no Docker, no AWS account)
// and checks the promises the README makes about who can write what.
import { readFileSync, readdirSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { beforeAll, describe, expect, it } from 'vitest'

// Amplify applies only the folder next to amplify.jsonc.
const folder = new URL('../../migrations/', import.meta.url)
const db = new PGlite()

const as = async (role: string, sql: string) => {
  await db.exec(`set role ${role}`)
  try {
    return await db.query<Record<string, unknown>>(sql)
  } finally {
    await db.exec('reset role')
  }
}

beforeAll(async () => {
  // The roles an Amplify backend already has before the first migration.
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    grant usage on schema public to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to service_role;`)
  for (const f of readdirSync(folder).filter((f) => f.endsWith('.sql')).sort()) await db.exec(readFileSync(new URL(f, folder), 'utf8'))
  await as('service_role', `insert into lifts (id, complex, station) values ('EL144', '153', '125 St')`)
  await as('service_role', `insert into outages (id, lift_id, started_at, first_seen, last_seen, reason, seen_from_start)
    values ('EL144@20270101T1200Z', 'EL144', '2027-01-01T12:00Z', now(), now(), 'Repair', true)`)
  await as('service_role', `insert into forecasts (id, outage_id, made_at, horizon_label, chance, sample_size, model_version)
    values ('f1', 'EL144@20270101T1200Z', now(), '3h', 0.7, 50, 'similar50-v2')`)
}, 30_000)

describe('the database', () => {
  for (const role of ['anon', 'authenticated']) {
    it(`${role} can read every table and write to none`, async () => {
      for (const table of ['lifts', 'outages', 'promises', 'forecasts', 'scores']) {
        await expect(as(role, `select * from ${table}`)).resolves.toBeDefined()
        await expect(as(role, `delete from ${table}`), table).rejects.toThrow(/permission denied/)
      }
      await expect(as(role, `insert into lifts (id, complex, station) values ('EL1', 'x', 'x')`)).rejects.toThrow(/permission denied/)
    })
  }

  it('nobody can change or delete a forecast after saving it, not even the settle job', async () => {
    await expect(as('service_role', `update forecasts set chance = 0.99 where id = 'f1'`)).rejects.toThrow(/append-only/)
    await expect(as('service_role', `delete from forecasts where id = 'f1'`)).rejects.toThrow(/append-only/)
    expect((await as('anon', `select chance from forecasts where id = 'f1'`)).rows).toEqual([{ chance: '0.7000' }])
  })

  it('the settle job can run twice: the same outage is one row', async () => {
    await expect(as('service_role', `insert into outages (id, lift_id, started_at, first_seen, last_seen, reason, seen_from_start)
      values ('again', 'EL144', '2027-01-01T12:00Z', now(), now(), 'Repair', true)`)).rejects.toThrow(/unique/)
  })

  it('refuses a chance outside 0 to 1', async () => {
    await expect(as('service_role', `insert into forecasts (id, outage_id, made_at, horizon_label, chance, sample_size, model_version)
      values ('f2', 'EL144@20270101T1200Z', now(), '3h', 1.2, 50, 'v')`)).rejects.toThrow(/check constraint/)
  })
})
