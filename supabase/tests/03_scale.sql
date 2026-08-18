\pset pager off
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
\timing on

-- 6,000 carer (numeric serials) + 4,000 resident (alphanumeric) = the stated fleet.
insert into devices (serial_number, asset_tag, device_type, role, hardware_model)
select (5100000 + g)::text, 'AT-C' || lpad(g::text, 6, '0'), 'carer',
       (array['RN','EN','AIN','Carer','Allied Health','Physiotherapist'])[1 + (g % 6)],
       (array['iPad 9th Gen','iPad 10th Gen','Samsung Tab A8'])[1 + (g % 3)]
from generate_series(1, 6000) g
on conflict do nothing;

insert into devices (serial_number, asset_tag, device_type, hardware_model)
select 'RES-' || lpad(g::text, 6, '0') || chr(65 + (g % 26)), 'AT-R' || lpad(g::text, 6, '0'), 'resident',
       (array['iPad 9th Gen','Samsung Tab A8','Lenovo Tab M10'])[1 + (g % 3)]
from generate_series(1, 4000) g
on conflict do nothing;

select 'total devices: ' || count(*) from devices;

-- Push a realistic slice of the fleet through a full cycle so the status
-- indexes have something to bite on.
select count(*) || ' allocated' from allocate_devices(
  array(select id from devices where status = 'in_office' order by serial_number limit 3000),
  (select id from sites where code = 'ASH'), null) where ok;

select count(*) || ' shipped' from ship_devices(
  array(select id from devices where status = 'allocated'), null) where ok;

-- Backdate a chunk so the overdue paths are exercised.
update devices set expected_return_date = current_date - 5
where status = 'shipped' and serial_number like '51001%';

analyze devices;
analyze device_history;

\echo '=== main table query: filtered + sorted + paginated ==='
explain (analyze, buffers, costs off)
select d.*, s.name from devices d left join sites s on s.id = d.site_id
where d.status = 'shipped'
order by d.expected_return_date desc, d.id
limit 50;

\echo '=== overdue view ==='
explain (analyze, costs off)
select count(*) from devices
where status = 'shipped' and expected_return_date < current_date;

\echo '=== search box: trigram across serial/asset tag ==='
explain (analyze, costs off)
select id, serial_number from devices
where serial_number ilike '%51005%' or asset_tag ilike '%51005%'
limit 50;

\echo '=== exact count for pagination over the whole fleet ==='
explain (analyze, costs off) select count(*) from devices;

\echo '=== scan resolution against 10k rows ==='
explain (analyze, costs off)
select * from resolve_scans(array['5103500', 'AT-R000900', 'UNKNOWN-CODE']);

\echo '=== dashboard aggregate ==='
select jsonb_pretty(dashboard_summary() - 'by_site' - 'recent_activity');

\echo '=== outstanding_at_site over 3000 devices ==='
explain (analyze, costs off)
select count(*) from outstanding_at_site((select id from sites where code = 'ASH'));

\echo '=== bulk receipt of 3000 devices in one transaction ==='
select count(*) || ' receipted' from receipt_devices(
  array(select id from devices where status = 'shipped'), null) where ok;

select 'history rows now: ' || count(*) from device_history;
select status, count(*) from devices group by status order by 1;
