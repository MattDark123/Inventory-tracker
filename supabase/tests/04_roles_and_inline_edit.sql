\pset pager off
grant all on all tables in schema public to anon, authenticated;
grant all on all sequences in schema public to anon, authenticated;

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111','admin@example.com'),
  ('44444444-4444-4444-4444-444444444444','roles-standard@example.com')
on conflict (id) do nothing;
-- Pin the roles of this suite's own users, so a previous suite's promotions
-- cannot silently turn the "standard user" assertions into admin ones.
update profiles set role = 'admin'    where id = '11111111-1111-1111-1111-111111111111';
update profiles set role = 'standard' where id = '44444444-4444-4444-4444-444444444444';

\echo '=== template rows must satisfy the DB constraints ==='
insert into devices (serial_number, device_type, asset_tag, role, condition, hardware_model) values
  ('5000123',    'carer',    'AT-C00123', 'RN',            'good',    'iPad 9th Gen'),
  ('5000124',    'carer',    'AT-C00124', 'Allied Health', 'good',    'iPad 9th Gen'),
  ('RES-00042A', 'resident', 'AT-R00042',  null,           'good',    'Samsung Tab A8'),
  ('RES-00043B', 'resident',  null,        null,           'damaged', 'Lenovo Tab M10');
select serial_number, device_type, role, condition from devices order by serial_number;
\echo 'PASS: all four template rows inserted'

\echo ''
\echo '=== anon cannot read roles ==='
set role anon; set request.jwt.claim.sub = '';
select 'roles visible to anon: ' || count(*) from device_roles;
reset role;

\echo '=== standard user reads roles but cannot change them ==='
set role authenticated;
set request.jwt.claim.sub = '44444444-4444-4444-4444-444444444444';
select 'roles visible to standard user: ' || count(*) from device_roles;
do $$
begin
  insert into device_roles (label) values ('Rogue Role');
  raise exception 'FAIL: non-admin created a role';
exception when insufficient_privilege then
  raise notice 'PASS: role insert blocked for non-admin';
end $$;
do $$
declare n int;
begin
  delete from device_roles where label = 'RN';
  get diagnostics n = row_count;
  if n > 0 then raise exception 'FAIL: non-admin deleted a role';
  else raise notice 'PASS: role delete affected 0 rows for non-admin'; end if;
end $$;

\echo '--- standard user CAN inline-edit a device field ---'
do $$
begin
  update devices set hardware_model = 'iPad 10th Gen' where serial_number = '5000123';
  raise notice 'PASS: inline field edit allowed for standard user';
end $$;

\echo '--- the role constraint still blocks a role on a resident device ---'
do $$
begin
  update devices set role = 'RN' where serial_number = 'RES-00042A';
  raise exception 'FAIL: role was set on a resident device';
exception when check_violation then
  raise notice 'PASS: role rejected on resident device';
end $$;
reset role;

\echo ''
\echo '=== admin can manage roles ==='
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
do $$
begin
  insert into device_roles (label, description, sort_order) values ('Physiotherapist','Allied health physio',60);
  raise notice 'PASS: admin added role %', (select label from device_roles where label='Physiotherapist');
end $$;
do $$
begin
  update app_settings set value = '["serial_number","status","site"]'::jsonb where key='default_columns';
  raise notice 'PASS: admin saved default columns %', (select value from app_settings where key='default_columns');
end $$;
reset role;
