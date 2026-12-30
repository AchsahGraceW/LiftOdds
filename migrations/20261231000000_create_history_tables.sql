-- Lift Odds history and scorecard tables (build plan Phase 6).
--
-- Who can do what:
--   anon, authenticated: read only (public history and scorecard). No grants for writes.
--   service_role (the settle job, SigV4-signed, server side only): writes. It bypasses RLS.
-- Every time is stored in UTC (timestamptz). The app converts to New York time on screen.

-- One step-free lift.
create table public.lifts (
  id          text primary key,              -- MTA equipment ID, e.g. EL143
  complex     text not null,                 -- MTA station complex ID
  station     text not null,
  from_level  text,
  to_level    text,
  verified    boolean not null default false,
  updated_at  timestamptz not null default now()
);

-- One finished or still-open outage. Lift ID plus start time is the natural key, so the
-- settle job can run twice and update instead of inserting again.
create table public.outages (
  id             text primary key,           -- "<lift>@<UTC start yyyymmddThhmmZ>"
  lift_id        text not null references public.lifts (id),
  started_at     timestamptz,
  first_seen     timestamptz not null,
  last_seen      timestamptz not null,
  returned_at    timestamptz,                -- null while still open
  reason         text not null,
  end_certain    boolean not null default true,
  seen_from_start boolean not null,
  updated_at     timestamptz not null default now(),
  unique (lift_id, started_at)
);
create index outages_lift_idx on public.outages (lift_id);
create index outages_returned_idx on public.outages (returned_at);

-- One version of a promised return time, in the order it was seen.
create table public.promises (
  outage_id   text not null references public.outages (id) on delete cascade,
  seen_at     timestamptz not null,
  promised_at timestamptz,
  primary key (outage_id, seen_at)
);

-- One prediction, saved before the result was known. Never edited after saving.
create table public.forecasts (
  id            text primary key,            -- "<outage id>|<horizon>|<model version>"
  outage_id     text not null references public.outages (id) on delete cascade,
  made_at       timestamptz not null,
  horizon_min   integer,                     -- null = "by the promised time"
  horizon_label text not null,               -- "1h", "3h", "promised"
  chance        numeric(5, 4) not null check (chance between 0 and 1),
  sample_size   integer not null check (sample_size >= 0),
  model_version text not null
);
create index forecasts_outage_idx on public.forecasts (outage_id);

-- One checked prediction.
create table public.scores (
  forecast_id text primary key references public.forecasts (id) on delete cascade,
  came_true   boolean not null,
  brier       numeric(6, 5) not null check (brier between 0 and 1),
  scored_at   timestamptz not null default now()
);

-- A forecast is a public record of what we said before we knew. Block edits at the database,
-- for every role, so even the settle job cannot rewrite one after the result is known.
create schema if not exists private;

create function private.forbid_forecast_edit() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'forecasts are append-only: % on % refused', tg_op, tg_table_name
    using errcode = '42501';
end $$;

create trigger forecasts_no_update before update on public.forecasts
  for each row execute function private.forbid_forecast_edit();
create trigger forecasts_no_delete before delete on public.forecasts
  for each row execute function private.forbid_forecast_edit();

-- Row level security: on for every table, read-only for the public.
alter table public.lifts enable row level security;
alter table public.outages enable row level security;
alter table public.promises enable row level security;
alter table public.forecasts enable row level security;
alter table public.scores enable row level security;

-- These tables hold public transit facts and our own forecasts: no personal data, no owners.
-- Reading every row is the intended public behaviour, so the read policies are open on purpose.
create policy "lifts_public_read" on public.lifts for select to anon, authenticated using (true);
create policy "outages_public_read" on public.outages for select to anon, authenticated using (true);
create policy "promises_public_read" on public.promises for select to anon, authenticated using (true);
create policy "forecasts_public_read" on public.forecasts for select to anon, authenticated using (true);
create policy "scores_public_read" on public.scores for select to anon, authenticated using (true);

-- Read grants only. No insert, update or delete for anon or authenticated, so a write from a
-- browser fails with 42501 even before RLS is checked.
grant select on public.lifts, public.outages, public.promises, public.forecasts, public.scores
  to anon, authenticated;
