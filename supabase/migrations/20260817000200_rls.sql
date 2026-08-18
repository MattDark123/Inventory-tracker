-- Row level security.
-- Any authenticated, active user can read everything and run the device
-- workflow. Admins additionally manage users, sites and settings.
-- Anonymous callers see nothing at all.

alter table profiles      enable row level security;
alter table sites         enable row level security;
alter table devices       enable row level security;
alter table device_notes  enable row level security;
alter table device_history enable row level security;
alter table saved_views   enable row level security;
alter table app_settings  enable row level security;

-- --- profiles --------------------------------------------------------------

create policy profiles_select on profiles
  for select to authenticated
  using (is_active_user());

create policy profiles_update_self on profiles
  for update to authenticated
  using (id = auth.uid())
  -- Users may edit their own name but not promote themselves.
  with check (
    id = auth.uid()
    and role = (select p.role from profiles p where p.id = auth.uid())
    and is_active = (select p.is_active from profiles p where p.id = auth.uid())
  );

create policy profiles_admin_write on profiles
  for update to authenticated
  using (is_admin())
  with check (is_admin());

create policy profiles_admin_delete on profiles
  for delete to authenticated
  using (is_admin() and id <> auth.uid());

-- --- sites -----------------------------------------------------------------

create policy sites_select on sites
  for select to authenticated
  using (is_active_user());

create policy sites_admin_insert on sites
  for insert to authenticated
  with check (is_admin());

create policy sites_admin_update on sites
  for update to authenticated
  using (is_admin())
  with check (is_admin());

create policy sites_admin_delete on sites
  for delete to authenticated
  using (is_admin());

-- --- devices ---------------------------------------------------------------

create policy devices_select on devices
  for select to authenticated
  using (is_active_user());

create policy devices_insert on devices
  for insert to authenticated
  with check (is_active_user());

create policy devices_update on devices
  for update to authenticated
  using (is_active_user())
  with check (is_active_user());

-- Devices are retired by marking condition, not deleted, so the audit trail
-- survives. Only admins can hard-delete.
create policy devices_admin_delete on devices
  for delete to authenticated
  using (is_admin());

-- --- notes -----------------------------------------------------------------

create policy device_notes_select on device_notes
  for select to authenticated
  using (is_active_user());

create policy device_notes_insert on device_notes
  for insert to authenticated
  with check (is_active_user() and created_by = auth.uid());

-- Notes are an append-only log: no update policy, and only admins may delete
-- (for genuine mistakes such as a note on the wrong device).
create policy device_notes_admin_delete on device_notes
  for delete to authenticated
  using (is_admin());

-- --- history ---------------------------------------------------------------

create policy device_history_select on device_history
  for select to authenticated
  using (is_active_user());

-- History rows are only ever written by the SECURITY DEFINER workflow
-- functions and the device triggers. No insert/update/delete policy exists,
-- so the audit trail cannot be rewritten through the API by anyone.

-- --- saved views -----------------------------------------------------------

create policy saved_views_select on saved_views
  for select to authenticated
  using (is_active_user() and (is_shared or owner_id = auth.uid()));

create policy saved_views_insert on saved_views
  for insert to authenticated
  with check (is_active_user() and owner_id = auth.uid());

create policy saved_views_update on saved_views
  for update to authenticated
  using (owner_id = auth.uid() or is_admin())
  with check (owner_id = auth.uid() or is_admin());

create policy saved_views_delete on saved_views
  for delete to authenticated
  using (owner_id = auth.uid() or is_admin());

-- --- settings --------------------------------------------------------------

create policy app_settings_select on app_settings
  for select to authenticated
  using (is_active_user());

create policy app_settings_admin_write on app_settings
  for all to authenticated
  using (is_admin())
  with check (is_admin());
