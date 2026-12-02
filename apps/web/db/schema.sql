-- Store schema. Safe to run again: every statement is guarded, so a second run changes nothing.
-- The database enforces the row rules itself, so a forged line or a leaked insert credential can
-- add at most one well-formed row per source per day (C48). Column order matches CENSUS_TABLE
-- and FIELDS_TABLE in packages/sources/src/censusRow.ts.

create table if not exists sources (
  key text primary key
);

insert into sources (key) values
  ('akron'),
  ('dallas'),
  ('dc'),
  ('denver'),
  ('detroit'),
  ('norfolk'),
  ('nys'),
  ('philadelphia'),
  ('pittsburgh'),
  ('stlouis')
on conflict (key) do nothing;

create table if not exists census_days (
  source text not null references sources (key),
  day date not null,
  taken_at timestamptz not null,
  status text not null,
  version text,
  basis text,
  total bigint,
  lead bigint,
  grr bigint,
  unknown bigint,
  non_lead bigint,
  primary key (source, day),
  constraint census_days_status check (status in (
    'ok',
    'feed-error',
    'bad-json',
    'transport-limit',
    'bad-count',
    'no-version',
    'bad-spec',
    'too-many-groups'
  )),
  constraint census_days_version check (version is null or version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'),
  constraint census_days_basis check (basis is null or basis in ('city class', 'combined sides')),
  constraint census_days_day check (day = (taken_at at time zone 'UTC')::date),
  constraint census_days_counts check (
    case
      when status = 'ok' then
        version is not null
        and total is not null and total >= 0
        and lead is not null and lead >= 0
        and grr is not null and grr >= 0
        and unknown is not null and unknown >= 0
        and non_lead is not null and non_lead >= 0
        and lead + grr + unknown + non_lead = total
      else
        total is null and lead is null and grr is null and unknown is null and non_lead is null
    end
  )
);

create table if not exists field_days (
  source text not null references sources (key),
  day date not null,
  taken_at timestamptz not null,
  status text not null,
  field_count integer,
  fields_hash text,
  primary key (source, day),
  constraint field_days_status check (status in ('ok', 'field-list-failed')),
  constraint field_days_day check (day = (taken_at at time zone 'UTC')::date),
  constraint field_days_fields check (
    case
      when status = 'ok' then
        field_count is not null and field_count between 1 and 2000
        and fields_hash is not null and fields_hash ~ '^[0-9a-f]{64}$'
      else
        field_count is null and fields_hash is null
    end
  )
);

-- All time rules live in this one function. It takes the current time as an argument so a test
-- can hand it a time just before midnight. It refuses a stamp before the first census, a stamp
-- more than 10 minutes ahead, and a stamp on a UTC day after today, even inside the 10 minutes.
create or replace function check_row_time(taken_at timestamptz, current_time_at timestamptz) returns void
language plpgsql
immutable
set search_path = pg_catalog
as $$
begin
  if taken_at < timestamptz '2026-11-17 00:00:00+00' then
    raise exception 'taken_at is before the first possible census' using errcode = '23514';
  end if;
  if taken_at > current_time_at + interval '10 minutes' then
    raise exception 'taken_at is more than 10 minutes ahead' using errcode = '23514';
  end if;
  if (taken_at at time zone 'UTC')::date > (current_time_at at time zone 'UTC')::date then
    raise exception 'taken_at is on a day after today in UTC' using errcode = '23514';
  end if;
end;
$$;

-- A table constraint cannot see the clock in a way that stays true after insert, so the window
-- is a trigger. It runs on insert only: an old row stays valid as time passes.
create or replace function check_taken_at_window() returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  perform public.check_row_time(new.taken_at, pg_catalog.now());
  return new;
end;
$$;

drop trigger if exists census_days_taken_at_window on census_days;
create trigger census_days_taken_at_window
  before insert on census_days
  for each row execute function check_taken_at_window();

drop trigger if exists field_days_taken_at_window on field_days;
create trigger field_days_taken_at_window
  before insert on field_days
  for each row execute function check_taken_at_window();
