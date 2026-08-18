\pset pager off

-- Supabase grants table privileges to anon/authenticated by default; RLS is
-- what actually restricts them. Replicate that so the policies are what's
-- under test, not missing grants.
grant all on all tables in schema public to anon, authenticated;
grant all on all sequences in schema public to anon, authenticated;

-- A third user who has been deactivated.
insert into auth.users (id, email) values ('33333333-3333-3333-3333-333333333333', 'gone@example.com');
update profiles set is_active = false where id = '33333333-3333-3333-3333-333333333333';

\echo '=== anon: must see nothing ==='
set role anon;
set request.jwt.claim.sub = '';
select 'devices visible to anon: ' || count(*) from devices;
select 'sites visible to anon: ' || count(*) from sites;
select 'history visible to anon: ' || count(*) from device_history;
reset role;

\echo '=== deactivated user: must see nothing ==='
set role authenticated;
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select 'devices visible to deactivated user: ' || count(*) from devices;
reset role;

\echo '=== standard active user: reads everything ==='
set role authenticated;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select 'devices visible: ' || count(*) from devices;
select 'history visible: ' || count(*) from device_history;

\echo '--- standard user CAN update a device ---'
do $$
begin
  update devices set hardware_model = 'iPad 10th Gen' where serial_number = '5000001';
  raise notice 'PASS: standard user updated a device';
end $$;

\echo '--- standard user CANNOT forge an audit row ---'
do $$
begin
  insert into device_history (device_id, event_type)
  values ((select id from devices limit 1), 'shipped');
  raise exception 'FAIL: audit trail was writable directly';
exception when insufficient_privilege then
  raise notice 'PASS: direct history insert blocked by RLS';
end $$;

\echo '--- standard user CANNOT delete an audit row ---'
do $$
declare n int;
begin
  delete from device_history where id = (select min(id) from device_history);
  get diagnostics n = row_count;
  if n > 0 then raise exception 'FAIL: audit row was deleted';
  else raise notice 'PASS: history delete affected 0 rows'; end if;
end $$;

\echo '--- standard user CANNOT create a site ---'
do $$
begin
  insert into sites (name) values ('Rogue Site');
  raise exception 'FAIL: non-admin created a site';
exception when insufficient_privilege then
  raise notice 'PASS: site insert blocked for non-admin';
end $$;

\echo '--- standard user CANNOT delete a device ---'
do $$
declare n int;
begin
  delete from devices where serial_number = '5000002';
  get diagnostics n = row_count;
  if n > 0 then raise exception 'FAIL: non-admin deleted a device';
  else raise notice 'PASS: device delete affected 0 rows for non-admin'; end if;
end $$;

\echo '--- standard user CANNOT promote themselves to admin ---'
do $$
declare r app_role;
begin
  update profiles set role = 'admin' where id = auth.uid();
  select role into r from profiles where id = auth.uid();
  if r = 'admin' then raise exception 'FAIL: user self-promoted to admin';
  else raise notice 'PASS: self-promotion blocked (role still %)', r; end if;
exception when insufficient_privilege then
  raise notice 'PASS: self-promotion blocked by policy';
end $$;

\echo '--- standard user CAN change their own display name ---'
do $$
begin
  update profiles set full_name = 'Field Staffer II' where id = auth.uid();
  raise notice 'PASS: own name updated to %', (select full_name from profiles where id = auth.uid());
end $$;

\echo '--- a note must be attributed to the author, not spoofed ---'
do $$
begin
  insert into device_notes (device_id, body, created_by)
  values ((select id from devices limit 1), 'spoofed', '11111111-1111-1111-1111-111111111111');
  raise exception 'FAIL: note was attributed to another user';
exception when insufficient_privilege then
  raise notice 'PASS: spoofed note author rejected';
end $$;

reset role;

\echo '=== admin: can manage sites and users ==='
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
do $$
begin
  insert into sites (name, code) values ('Admin Added Site', 'AAS');
  raise notice 'PASS: admin created a site';
end $$;
do $$
begin
  update profiles set role = 'admin' where email = 'field@example.com';
  raise notice 'PASS: admin promoted another user to %',
    (select role from profiles where email = 'field@example.com');
end $$;
reset role;

\echo '=== workflow functions reject an unauthenticated caller ==='
set role anon;
set request.jwt.claim.sub = '';
do $$
begin
  perform ship_devices(array(select gen_random_uuid()), null);
  raise exception 'FAIL: anon reached a workflow function';
exception
  when insufficient_privilege then raise notice 'PASS: anon has no execute grant';
  when sqlstate '28000' then raise notice 'PASS: workflow rejected unauthenticated caller';
end $$;
reset role;
