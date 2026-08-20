-- Admin-configurable device roles and default table columns.
--
-- Roles started life as a hardcoded list in the app. Moving them into a table
-- lets an admin add, rename, reorder or retire one without a redeploy, while
-- devices.role stays free text so historical values survive a role being
-- removed from the picker.

create table device_roles (
  id          uuid primary key default gen_random_uuid(),
  label       citext not null unique,
  description text,
  sort_order  integer not null default 100,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index device_roles_active on device_roles (is_active, sort_order, label);

create trigger device_roles_touch_updated_at
  before update on device_roles
  for each row execute function touch_updated_at();

insert into device_roles (label, description, sort_order) values
  ('RN',            'Registered Nurse',          10),
  ('EN',            'Enrolled Nurse',            20),
  ('AIN',           'Assistant in Nursing',      30),
  ('Carer',         'Carer',                     40),
  ('Allied Health', 'Allied Health Specialist',  50)
on conflict (label) do nothing;

alter table device_roles enable row level security;

create policy device_roles_select on device_roles
  for select to authenticated
  using (is_active_user());

create policy device_roles_admin_write on device_roles
  for all to authenticated
  using (is_admin())
  with check (is_admin());

-- Default set of visible table columns, applied to users who have not chosen
-- their own. An empty array means "show everything".
insert into app_settings (key, value)
values ('default_columns', '[]'::jsonb)
on conflict (key) do nothing;
