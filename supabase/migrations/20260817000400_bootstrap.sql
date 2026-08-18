-- Bootstrap: the office site must exist before anything can be receipted.

insert into sites (name, code, is_office, is_active)
values ('Office', 'OFFICE', true, true)
on conflict (name) do nothing;

-- Devices default to sitting in the office.
alter table devices
  alter column site_id set default office_site_id();

-- ---------------------------------------------------------------------------
-- Execution grants
-- ---------------------------------------------------------------------------
-- These are SECURITY DEFINER, so be explicit rather than relying on the
-- default PUBLIC execute grant. Each one also re-checks the caller, but an
-- anonymous key should not be able to reach them at all.

do $$
declare
  fn text;
begin
  foreach fn in array array[
    'allocate_devices(uuid[], uuid, text)',
    'ship_devices(uuid[], integer)',
    'return_devices(uuid[])',
    'receipt_devices(uuid[], device_condition)',
    'unallocate_devices(uuid[])',
    'set_assigned_name(uuid[], text)',
    'resolve_scans(text[])',
    'outstanding_at_site(uuid)',
    'dashboard_summary()',
    'office_site_id()',
    'require_active_user()'
  ] loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end;
$$;

revoke all on function is_admin() from public, anon;
revoke all on function is_active_user() from public, anon;
grant execute on function is_admin() to authenticated;
grant execute on function is_active_user() to authenticated;
