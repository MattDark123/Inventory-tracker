-- Distinct values powering the filter dropdowns. Doing this server-side keeps
-- the table page from pulling 10k rows just to build a six-item menu.

create or replace function device_facets()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when (select is_active_user()) then jsonb_build_object(
    'roles', (
      select coalesce(jsonb_agg(r order by r), '[]'::jsonb)
      from (select distinct role as r from devices where role is not null) t
    ),
    'models', (
      select coalesce(jsonb_agg(m order by m), '[]'::jsonb)
      from (select distinct hardware_model as m from devices where hardware_model is not null) t
    ),
    'has_unroled', (
      select exists (select 1 from devices where role is null)
    )
  ) end;
$$;

revoke all on function device_facets() from public, anon;
grant execute on function device_facets() to authenticated;
