-- Workflow engine.
--
-- Every state transition runs through one of these functions rather than a
-- direct table write. A bulk action on hundreds of devices is then a single
-- transaction that either fully applies or fully rolls back, and the audit
-- trail can never drift out of sync with device state.
--
-- They are SECURITY DEFINER because device_history has no insert policy: the
-- audit trail is writable only through this file. Each function therefore
-- checks is_active_user() itself before touching anything.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function office_site_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id from sites where is_office limit 1;
$$;

create or replace function require_active_user()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;
  if not exists (select 1 from profiles where id = uid and is_active) then
    raise exception 'Your account is not active' using errcode = '42501';
  end if;
  return uid;
end;
$$;

-- Result shape shared by every bulk action, so the UI can report per-device
-- outcomes instead of a single opaque success/failure.
create type workflow_result as (
  device_id     uuid,
  serial_number citext,
  ok            boolean,
  message       text
);

-- ---------------------------------------------------------------------------
-- Generic audit trigger for direct edits (device detail form, inline edits)
-- ---------------------------------------------------------------------------

create or replace function audit_device_changes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  diff jsonb := '{}'::jsonb;
  col  text;
  old_v jsonb;
  new_v jsonb;
begin
  if tg_op = 'INSERT' then
    insert into device_history (device_id, event_type, to_status, to_site_id, actor_id)
    values (new.id, 'created', new.status, new.site_id, auth.uid());
    return new;
  end if;

  -- Workflow functions write their own, richer history rows.
  if coalesce(current_setting('app.suppress_device_audit', true), 'off') = 'on' then
    return new;
  end if;

  foreach col in array array[
    'serial_number', 'asset_tag', 'device_type', 'role', 'assigned_name',
    'site_id', 'status', 'condition', 'hardware_model', 'latest_note',
    'date_allocated', 'date_shipped', 'expected_return_date',
    'date_returned', 'date_receipted'
  ] loop
    old_v := to_jsonb(old) -> col;
    new_v := to_jsonb(new) -> col;
    if old_v is distinct from new_v then
      diff := diff || jsonb_build_object(col, jsonb_build_object('from', old_v, 'to', new_v));
    end if;
  end loop;

  if diff <> '{}'::jsonb then
    insert into device_history (
      device_id, event_type, from_status, to_status, from_site_id, to_site_id, changes, actor_id
    )
    values (
      new.id, 'updated',
      case when old.status is distinct from new.status then old.status end,
      case when old.status is distinct from new.status then new.status end,
      case when old.site_id is distinct from new.site_id then old.site_id end,
      case when old.site_id is distinct from new.site_id then new.site_id end,
      diff, auth.uid()
    );
  end if;

  return new;
end;
$$;

create trigger devices_audit_insert
  after insert on devices
  for each row execute function audit_device_changes();

create trigger devices_audit_update
  after update on devices
  for each row execute function audit_device_changes();

create or replace function audit_note_added()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  prior text := coalesce(current_setting('app.suppress_device_audit', true), 'off');
begin
  insert into device_history (device_id, event_type, detail, actor_id)
  values (new.device_id, 'note_added', left(new.body, 500), coalesce(new.created_by, auth.uid()));

  -- Keep the denormalised copy in step without logging a second 'updated' row.
  -- Restore rather than clear, so a caller that already suppressed stays suppressed.
  perform set_config('app.suppress_device_audit', 'on', true);
  update devices
     set latest_note = new.body, latest_note_at = new.created_at
   where id = new.device_id;
  perform set_config('app.suppress_device_audit', prior, true);

  return new;
end;
$$;

create trigger device_notes_audit
  after insert on device_notes
  for each row execute function audit_note_added();

-- ---------------------------------------------------------------------------
-- 1. Allocate to a site (pre-shipment)
-- ---------------------------------------------------------------------------

create or replace function allocate_devices(
  p_device_ids uuid[],
  p_site_id uuid,
  p_assigned_name text default null
)
returns setof workflow_result
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := require_active_user();
  d   record;
begin
  if not exists (select 1 from sites where id = p_site_id and is_active) then
    raise exception 'Unknown or inactive site' using errcode = '22023';
  end if;
  if exists (select 1 from sites where id = p_site_id and is_office) then
    raise exception 'Devices cannot be allocated to the office; receipt them into stock instead'
      using errcode = '22023';
  end if;

  perform set_config('app.suppress_device_audit', 'on', true);

  for d in
    select * from devices where id = any(p_device_ids) for update
  loop
    if d.status not in ('in_office', 'allocated') then
      return next (d.id, d.serial_number, false,
        format('Cannot allocate a device that is %s', replace(d.status::text, '_', ' ')))::workflow_result;
      continue;
    end if;

    update devices
       set site_id        = p_site_id,
           status         = 'allocated',
           date_allocated = now(),
           assigned_name  = coalesce(nullif(btrim(p_assigned_name), ''), assigned_name),
           -- A fresh loan clears the previous cycle's shipment dates.
           date_shipped   = null,
           expected_return_date = null,
           date_returned  = null,
           date_receipted = null
     where id = d.id;

    insert into device_history (
      device_id, event_type, from_status, to_status, from_site_id, to_site_id, actor_id
    )
    values (d.id, 'allocated', d.status, 'allocated', d.site_id, p_site_id, uid);

    return next (d.id, d.serial_number, true, null)::workflow_result;
  end loop;

  perform set_config('app.suppress_device_audit', 'off', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Ship
-- ---------------------------------------------------------------------------

create or replace function ship_devices(
  p_device_ids uuid[],
  p_loan_days integer default null
)
returns setof workflow_result
language plpgsql
security definer
set search_path = public
as $$
declare
  uid       uuid := require_active_user();
  d         record;
  loan_days integer;
  shipped   timestamptz := now();
begin
  perform set_config('app.suppress_device_audit', 'on', true);

  for d in
    select dv.*, s.default_loan_days as site_loan_days
      from devices dv
      left join sites s on s.id = dv.site_id
     where dv.id = any(p_device_ids)
     for update of dv
  loop
    if d.status <> 'allocated' then
      return next (d.id, d.serial_number, false,
        format('Only allocated devices can be shipped (this one is %s)',
               replace(d.status::text, '_', ' ')))::workflow_result;
      continue;
    end if;

    -- Explicit override wins, then the site's own loan period, then the global default.
    loan_days := coalesce(p_loan_days, d.site_loan_days, default_loan_days());

    update devices
       set status               = 'shipped',
           date_shipped         = shipped,
           expected_return_date = (shipped + make_interval(days => loan_days))::date
     where id = d.id;

    insert into device_history (
      device_id, event_type, from_status, to_status, from_site_id, to_site_id, detail, actor_id
    )
    values (d.id, 'shipped', d.status, 'shipped', d.site_id, d.site_id,
            format('Expected back %s (%s day loan)',
                   (shipped + make_interval(days => loan_days))::date, loan_days), uid);

    return next (d.id, d.serial_number, true, null)::workflow_result;
  end loop;

  perform set_config('app.suppress_device_audit', 'off', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Return from site
-- ---------------------------------------------------------------------------

create or replace function return_devices(p_device_ids uuid[])
returns setof workflow_result
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := require_active_user();
  d   record;
begin
  perform set_config('app.suppress_device_audit', 'on', true);

  for d in
    select * from devices where id = any(p_device_ids) for update
  loop
    if d.status <> 'shipped' then
      return next (d.id, d.serial_number, false,
        format('Only shipped devices can be returned (this one is %s)',
               replace(d.status::text, '_', ' ')))::workflow_result;
      continue;
    end if;

    update devices
       set status        = 'returned',
           date_returned = now()
     where id = d.id;

    insert into device_history (
      device_id, event_type, from_status, to_status, from_site_id, to_site_id, actor_id
    )
    values (d.id, 'returned', d.status, 'returned', d.site_id, d.site_id, uid);

    return next (d.id, d.serial_number, true, null)::workflow_result;
  end loop;

  perform set_config('app.suppress_device_audit', 'off', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Receipt back into stock
-- ---------------------------------------------------------------------------

create or replace function receipt_devices(
  p_device_ids uuid[],
  p_condition device_condition default null
)
returns setof workflow_result
language plpgsql
security definer
set search_path = public
as $$
declare
  uid    uuid := require_active_user();
  office uuid := office_site_id();
  d      record;
  note   text;
begin
  if office is null then
    raise exception 'No office site configured. Mark one site as the office first.'
      using errcode = '22023';
  end if;

  perform set_config('app.suppress_device_audit', 'on', true);

  for d in
    select * from devices where id = any(p_device_ids) for update
  loop
    if d.status not in ('returned', 'shipped') then
      return next (d.id, d.serial_number, false,
        format('Only returned or shipped devices can be receipted (this one is %s)',
               replace(d.status::text, '_', ' ')))::workflow_result;
      continue;
    end if;

    -- Receipting straight from 'shipped' happens when a box turns up at the
    -- office without anyone marking it returned at the site first.
    note := case when d.status = 'shipped' then 'Receipted without a prior return step' end;

    update devices
       set status         = 'in_office',
           site_id        = office,
           date_returned  = coalesce(date_returned, now()),
           date_receipted = now(),
           condition      = coalesce(p_condition, condition),
           -- Loan is over: the device is free stock again.
           assigned_name  = null,
           date_allocated = null
     where id = d.id;

    insert into device_history (
      device_id, event_type, from_status, to_status, from_site_id, to_site_id, detail, actor_id
    )
    values (d.id, 'receipted', d.status, 'in_office', d.site_id, office, note, uid);

    return next (d.id, d.serial_number, true, null)::workflow_result;
  end loop;

  perform set_config('app.suppress_device_audit', 'off', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- Cancel an allocation before shipment
-- ---------------------------------------------------------------------------

create or replace function unallocate_devices(p_device_ids uuid[])
returns setof workflow_result
language plpgsql
security definer
set search_path = public
as $$
declare
  uid    uuid := require_active_user();
  office uuid := office_site_id();
  d      record;
begin
  perform set_config('app.suppress_device_audit', 'on', true);

  for d in
    select * from devices where id = any(p_device_ids) for update
  loop
    if d.status <> 'allocated' then
      return next (d.id, d.serial_number, false,
        'Only allocated devices can have their allocation cancelled')::workflow_result;
      continue;
    end if;

    update devices
       set status         = 'in_office',
           site_id        = office,
           date_allocated = null,
           assigned_name  = null
     where id = d.id;

    insert into device_history (
      device_id, event_type, from_status, to_status, from_site_id, to_site_id, actor_id
    )
    values (d.id, 'unallocated', d.status, 'in_office', d.site_id, office, uid);

    return next (d.id, d.serial_number, true, null)::workflow_result;
  end loop;

  perform set_config('app.suppress_device_audit', 'off', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- Bulk assigned-name change (does not move a device through the workflow)
-- ---------------------------------------------------------------------------

create or replace function set_assigned_name(p_device_ids uuid[], p_name text)
returns setof workflow_result
language plpgsql
security definer
set search_path = public
as $$
declare
  d       record;
  cleaned text := nullif(btrim(p_name), '');
begin
  perform require_active_user();

  for d in
    select * from devices where id = any(p_device_ids) for update
  loop
    -- The generic audit trigger records this one; no suppression here.
    update devices set assigned_name = cleaned where id = d.id;
    return next (d.id, d.serial_number, true, null)::workflow_result;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Scan resolution: match a scanned code against serial number OR asset tag
-- ---------------------------------------------------------------------------

create or replace function resolve_scans(p_codes text[])
returns table (
  code          text,
  device_id     uuid,
  serial_number citext,
  asset_tag     citext,
  device_type   device_type,
  status        device_status,
  condition     device_condition,
  assigned_name text,
  site_name     citext,
  matched_on    text
)
language sql
stable
security definer
set search_path = public
as $$
  with input as (
    select distinct btrim(c) as code
      from unnest(p_codes) as c
     where btrim(c) <> ''
  )
  select
    i.code,
    d.id,
    d.serial_number,
    d.asset_tag,
    d.device_type,
    d.status,
    d.condition,
    d.assigned_name,
    s.name,
    case
      when d.id is null then null
      when d.serial_number = i.code::citext then 'serial_number'
      else 'asset_tag'
    end
  from input i
  left join devices d
    on d.serial_number = i.code::citext
    or d.asset_tag = i.code::citext
  left join sites s on s.id = d.site_id
  where (select is_active_user());
$$;

-- ---------------------------------------------------------------------------
-- Receipting reconciliation: what is still outstanding at a site
-- ---------------------------------------------------------------------------

create or replace function outstanding_at_site(p_site_id uuid)
returns table (
  device_id            uuid,
  serial_number        citext,
  asset_tag            citext,
  device_type          device_type,
  status               device_status,
  assigned_name        text,
  expected_return_date date,
  days_overdue         integer
)
language sql
stable
security definer
set search_path = public
as $$
  select
    d.id, d.serial_number, d.asset_tag, d.device_type, d.status, d.assigned_name,
    d.expected_return_date,
    greatest(0, (current_date - d.expected_return_date))::integer
  from devices d
  where d.site_id = p_site_id
    and d.status in ('shipped', 'returned')
    and (select is_active_user())
  order by d.expected_return_date nulls last, d.serial_number;
$$;

-- ---------------------------------------------------------------------------
-- Dashboard aggregates (one round trip instead of six)
-- ---------------------------------------------------------------------------

create or replace function dashboard_summary()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when (select is_active_user()) then jsonb_build_object(
    'total', (select count(*) from devices),
    'by_status', (
      select coalesce(jsonb_object_agg(status, n), '{}'::jsonb)
      from (select status, count(*) as n from devices group by status) t
    ),
    'by_type', (
      select coalesce(jsonb_object_agg(device_type, n), '{}'::jsonb)
      from (select device_type, count(*) as n from devices group by device_type) t
    ),
    'by_condition', (
      select coalesce(jsonb_object_agg(condition, n), '{}'::jsonb)
      from (select condition, count(*) as n from devices group by condition) t
    ),
    'overdue', (
      select count(*) from devices
      where status = 'shipped' and expected_return_date < current_date
    ),
    'due_this_week', (
      select count(*) from devices
      where status = 'shipped'
        and expected_return_date between current_date and current_date + 7
    ),
    'by_site', (
      select coalesce(jsonb_agg(t), '[]'::jsonb) from (
        select s.id, s.name, s.is_office,
               count(d.id) filter (where d.id is not null) as total,
               count(d.id) filter (where d.status = 'shipped') as shipped,
               count(d.id) filter (where d.status = 'allocated') as allocated,
               count(d.id) filter (where d.status = 'returned') as returned,
               count(d.id) filter (where d.status = 'shipped'
                                     and d.expected_return_date < current_date) as overdue
          from sites s
          left join devices d on d.site_id = s.id
         where s.is_active
         group by s.id, s.name, s.is_office
         order by count(d.id) desc, s.name
      ) t
    ),
    'recent_activity', (
      select coalesce(jsonb_agg(t), '[]'::jsonb) from (
        select h.id, h.event_type, h.created_at, d.serial_number,
               p.full_name as actor_name
          from device_history h
          join devices d on d.id = h.device_id
          left join profiles p on p.id = h.actor_id
         order by h.created_at desc
         limit 12
      ) t
    )
  ) end;
$$;
