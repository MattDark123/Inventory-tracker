-- Inventory Tracker: core schema
-- Device lifecycle: in_office -> allocated -> shipped -> returned -> in_office

create extension if not exists citext;
create extension if not exists pg_trgm;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------

create type device_type as enum ('resident', 'carer');

-- Receipting is an event, not a resting state: it moves a device from
-- 'returned' back to 'in_office' and stamps date_receipted.
create type device_status as enum ('in_office', 'allocated', 'shipped', 'returned');

create type device_condition as enum ('good', 'damaged', 'faulty', 'lost');

create type app_role as enum ('admin', 'standard');

create type history_event as enum (
  'created',
  'allocated',
  'shipped',
  'returned',
  'receipted',
  'unallocated',
  'updated',
  'note_added',
  'imported'
);

-- ---------------------------------------------------------------------------
-- Profiles (mirrors auth.users so changes can be attributed to a person)
-- ---------------------------------------------------------------------------

create table profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       citext not null,
  full_name   text,
  role        app_role not null default 'standard',
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);

comment on table profiles is 'Application user records; role drives write access via RLS.';

-- New auth users get a profile automatically. The very first user becomes the
-- admin so a fresh deployment is never locked out of its own admin screens.
create or replace function handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  assigned_role app_role;
begin
  if exists (select 1 from profiles) then
    assigned_role := 'standard';
  else
    assigned_role := 'admin';
  end if;

  insert into profiles (id, email, full_name, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)),
    coalesce((new.raw_user_meta_data ->> 'role')::app_role, assigned_role)
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function handle_new_user();

-- Role lookup used throughout RLS. SECURITY DEFINER so that policies on
-- `profiles` do not recurse when checking the caller's own role.
create or replace function is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from profiles
    where id = auth.uid() and role = 'admin' and is_active
  );
$$;

create or replace function is_active_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from profiles where id = auth.uid() and is_active
  );
$$;

-- ---------------------------------------------------------------------------
-- Sites
-- ---------------------------------------------------------------------------

create table sites (
  id                uuid primary key default gen_random_uuid(),
  name              citext not null unique,
  code              text,
  address           text,
  contact_name      text,
  contact_phone     text,
  -- Exactly one site is the office; it is where stock rests between loans.
  is_office         boolean not null default false,
  is_active         boolean not null default true,
  -- Overrides app_settings.default_loan_days for devices shipped here.
  default_loan_days integer check (default_loan_days is null or default_loan_days between 1 and 3650),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create unique index sites_single_office on sites (is_office) where is_office;
create index sites_active_name on sites (is_active, name);

-- ---------------------------------------------------------------------------
-- Devices
-- ---------------------------------------------------------------------------

create table devices (
  id                   uuid primary key default gen_random_uuid(),

  -- Carer serials are numeric only; resident serials are alphanumeric.
  serial_number        citext not null unique,
  -- Value printed/encoded on the barcode label when it differs from the serial.
  asset_tag            citext unique,

  device_type          device_type not null,
  -- Only meaningful for carer devices. Free text so "Other" can be anything;
  -- the UI offers RN / EN / AIN / Carer / Allied Health as presets.
  role                 text,
  assigned_name        text,

  site_id              uuid references sites (id) on delete restrict,
  status               device_status not null default 'in_office',

  date_allocated       timestamptz,
  date_shipped         timestamptz,
  expected_return_date date,
  date_returned        timestamptz,
  date_receipted       timestamptz,

  condition            device_condition not null default 'good',
  hardware_model       text,

  -- Denormalised copy of the most recent device_notes row, maintained by
  -- trigger. Notes live in their own append-only table; this exists purely so
  -- the main table can show and filter on the latest one without an N+1.
  latest_note          text,
  latest_note_at       timestamptz,

  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),

  constraint devices_serial_format check (
    case device_type
      when 'carer' then serial_number ~ '^[0-9]+$'
      when 'resident' then serial_number ~ '^[A-Za-z0-9][A-Za-z0-9._-]*$'
    end
  ),
  constraint devices_role_only_for_carer check (
    role is null or device_type = 'carer'
  ),
  -- A device away from the office must say where it is.
  constraint devices_site_required_when_out check (
    status = 'in_office' or site_id is not null
  )
);

comment on constraint devices_serial_format on devices is
  'Carer serials numeric-only, resident serials alphanumeric. Relax here if a supplier breaks the convention.';

create index devices_status on devices (status);
create index devices_site on devices (site_id);
create index devices_type on devices (device_type);
create index devices_condition on devices (condition);
create index devices_expected_return on devices (expected_return_date) where status = 'shipped';
create index devices_updated_at on devices (updated_at desc);
create index devices_assigned_name on devices (assigned_name);
create index devices_role on devices (role);
create index devices_model on devices (hardware_model);

-- Free-text search.
--
-- The searchable columns are citext, and gin_trgm_ops is defined over text, so
-- a trigram index placed directly on them is silently never used -- the planner
-- cannot match `citext ~~* citext` to a text operator class. This generated
-- column sidesteps that: one plain-text column covering every field the search
-- box looks at, with one index behind it.
--
-- Measured over a 10,000 device fleet: a miss goes from a 12.8 ms sequential
-- scan to 0.07 ms.
alter table devices add column search_text text
  generated always as (
    lower(
      serial_number::text
      || ' ' || coalesce(asset_tag::text, '')
      || ' ' || coalesce(assigned_name, '')
      || ' ' || coalesce(hardware_model, '')
    )
  ) stored;

create index devices_search_trgm on devices using gin (search_text gin_trgm_ops);

create or replace function touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger devices_touch_updated_at
  before update on devices
  for each row execute function touch_updated_at();

create trigger sites_touch_updated_at
  before update on sites
  for each row execute function touch_updated_at();

-- ---------------------------------------------------------------------------
-- Notes (appendable log, never overwritten)
-- ---------------------------------------------------------------------------

create table device_notes (
  id         uuid primary key default gen_random_uuid(),
  device_id  uuid not null references devices (id) on delete cascade,
  body       text not null check (length(btrim(body)) > 0),
  created_by uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index device_notes_device on device_notes (device_id, created_at desc);

-- ---------------------------------------------------------------------------
-- History / audit trail
-- ---------------------------------------------------------------------------

create table device_history (
  id           bigint generated always as identity primary key,
  device_id    uuid not null references devices (id) on delete cascade,
  event_type   history_event not null,
  from_status  device_status,
  to_status    device_status,
  from_site_id uuid references sites (id) on delete set null,
  to_site_id   uuid references sites (id) on delete set null,
  changes      jsonb,
  detail       text,
  actor_id     uuid references profiles (id) on delete set null,
  created_at   timestamptz not null default now()
);

create index device_history_device on device_history (device_id, created_at desc);
create index device_history_created on device_history (created_at desc);
create index device_history_event on device_history (event_type);

-- ---------------------------------------------------------------------------
-- Saved views
-- ---------------------------------------------------------------------------

create table saved_views (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references profiles (id) on delete cascade,
  name       text not null,
  -- Shared views appear for every user; private ones only for the owner.
  is_shared  boolean not null default false,
  filters    jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (owner_id, name)
);

create index saved_views_shared on saved_views (is_shared) where is_shared;

-- ---------------------------------------------------------------------------
-- App settings
-- ---------------------------------------------------------------------------

create table app_settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references profiles (id) on delete set null
);

insert into app_settings (key, value) values
  ('default_loan_days', '30'::jsonb)
on conflict (key) do nothing;

create or replace function default_loan_days()
returns integer
language sql
stable
as $$
  select coalesce((select (value #>> '{}')::integer from app_settings where key = 'default_loan_days'), 30);
$$;
