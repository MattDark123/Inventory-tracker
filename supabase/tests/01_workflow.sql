\set ON_ERROR_STOP on
\pset pager off

-- Two users: an admin (first inserted) and a standard user.
insert into auth.users (id, email, raw_user_meta_data)
values ('11111111-1111-1111-1111-111111111111', 'admin@example.com', '{"full_name":"Ada Admin"}'::jsonb),
       ('22222222-2222-2222-2222-222222222222', 'field@example.com', '{"full_name":"Field Staffer"}'::jsonb);

select '--- profiles created by trigger (first user should be admin) ---' as step;
select email, role, is_active from profiles order by created_at;

insert into sites (name, code, is_office, default_loan_days)
values ('Bupa Ashfield', 'ASH', false, null),
       ('Regis Woodlands', 'WDL', false, 45);

insert into devices (serial_number, asset_tag, device_type, role, hardware_model)
values ('5000001', 'AT-C00001', 'carer', 'RN', 'iPad 9th Gen'),
       ('5000002', 'AT-C00002', 'carer', 'Physiotherapist', 'iPad 9th Gen'),
       ('RES-0001A', 'AT-R00001', 'resident', null, 'Samsung Tab A8');

-- Act as the standard user from here on.
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';

select '--- devices default into the office ---' as step;
select d.serial_number, d.status, s.name as site from devices d join sites s on s.id = d.site_id order by 1;

select '--- 1. allocate ---' as step;
select * from allocate_devices(
  (select array_agg(id) from devices),
  (select id from sites where code = 'ASH'),
  'K. Nguyen'
);
select serial_number, status, site_id is not null as has_site, assigned_name,
       date_allocated is not null as allocated_stamped
from devices order by 1;

select '--- 2. ship (site has no override, global default 30 applies) ---' as step;
select * from ship_devices((select array_agg(id) from devices), null);
select serial_number, status, date_shipped::date, expected_return_date,
       expected_return_date - current_date as days_out
from devices order by 1;

select '--- ship again: already shipped, must be rejected not silently applied ---' as step;
select serial_number, ok, message from ship_devices((select array_agg(id) from devices), null);

select '--- 3. return only two of the three ---' as step;
select * from return_devices(array(select id from devices where serial_number in ('5000001','5000002')));

select '--- outstanding_at_site: all three still out, one never marked returned ---' as step;
select serial_number, status, days_overdue from outstanding_at_site((select id from sites where code = 'ASH'));

select '--- 4. receipt: two returned + one straight from shipped ---' as step;
select * from receipt_devices((select array_agg(id) from devices), null);
select serial_number, status, s.name as site, assigned_name, date_returned is not null as returned_stamped,
       date_receipted is not null as receipted_stamped
from devices d join sites s on s.id = d.site_id order by 1;

select '--- site-level loan override (45 days at Woodlands) ---' as step;
select * from allocate_devices(array(select id from devices where serial_number = '5000001'),
                               (select id from sites where code = 'WDL'), null);
select * from ship_devices(array(select id from devices where serial_number = '5000001'), null);
select serial_number, expected_return_date - current_date as days_out from devices where serial_number = '5000001';

select '--- explicit per-shipment override wins (7 days) ---' as step;
select * from allocate_devices(array(select id from devices where serial_number = '5000002'),
                               (select id from sites where code = 'WDL'), null);
select * from ship_devices(array(select id from devices where serial_number = '5000002'), 7);
select serial_number, expected_return_date - current_date as days_out from devices where serial_number = '5000002';

select '--- notes append and denormalise ---' as step;
insert into device_notes (device_id, body, created_by)
values ((select id from devices where serial_number = '5000001'), 'Screen has a hairline crack',
        '22222222-2222-2222-2222-222222222222');
insert into device_notes (device_id, body, created_by)
values ((select id from devices where serial_number = '5000001'), 'Charger missing from box',
        '22222222-2222-2222-2222-222222222222');
select body, created_at is not null as stamped from device_notes order by created_at;
select serial_number, latest_note from devices where serial_number = '5000001';

select '--- scan resolution: serial, asset tag, and an unknown code ---' as step;
select code, serial_number, matched_on, status from resolve_scans(array['5000001', 'AT-R00001', 'NOPE-123']);

select '--- direct edit writes an audit row ---' as step;
update devices set assigned_name = 'M. Silva', condition = 'damaged' where serial_number = 'RES-0001A';

select '--- full history for 5000001 ---' as step;
select event_type, from_status, to_status, detail,
       (select email from profiles p where p.id = h.actor_id) as actor
from device_history h
where device_id = (select id from devices where serial_number = '5000001')
order by created_at, id;

select '--- history for RES-0001A shows the field diff ---' as step;
select event_type, changes
from device_history
where device_id = (select id from devices where serial_number = 'RES-0001A')
  and event_type = 'updated';

select '--- constraint: carer serials must be numeric ---' as step;
do $$
begin
  insert into devices (serial_number, device_type) values ('ABC123', 'carer');
  raise exception 'FAIL: alphanumeric carer serial was accepted';
exception when check_violation then
  raise notice 'PASS: carer serial format rejected';
end $$;

select '--- constraint: role cannot be set on a resident device ---' as step;
do $$
begin
  insert into devices (serial_number, device_type, role) values ('RES-9999Z', 'resident', 'RN');
  raise exception 'FAIL: role on a resident device was accepted';
exception when check_violation then
  raise notice 'PASS: role rejected on resident device';
end $$;

select '--- constraint: cannot allocate to the office ---' as step;
do $$
begin
  perform allocate_devices(array(select id from devices limit 1), (select id from sites where is_office));
  raise exception 'FAIL: allocation to the office was accepted';
exception when sqlstate '22023' then
  raise notice 'PASS: allocation to the office rejected';
end $$;

select '--- dashboard summary ---' as step;
select jsonb_pretty(dashboard_summary());

select '--- facets ---' as step;
select jsonb_pretty(device_facets());
