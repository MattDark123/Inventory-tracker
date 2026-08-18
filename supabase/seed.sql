-- Optional demo data for local development (`supabase db reset`).
-- Do NOT run this against production.

insert into sites (name, code, address, contact_name, contact_phone, is_office, default_loan_days)
values
  ('Bupa Ashfield',            'ASH', '12 Liverpool Rd, Ashfield NSW 2131',      'Kaur, P.',   '02 9000 1001', false, 30),
  ('Regis Woodlands',          'WDL', '5 Salvado Rd, Woodlands WA 6018',         'Nguyen, T.', '08 9000 1002', false, 30),
  ('Estia Health Coorparoo',   'CPO', '39 Cavendish Rd, Coorparoo QLD 4151',     'Okafor, A.', '07 9000 1003', false, 45),
  ('Uniting Wesley Gardens',   'WGD', '25 Havenview Rd, Terrey Hills NSW 2084',  'Silva, M.',  '02 9000 1004', false, 30),
  ('Southern Cross Care Myrtleford', 'MYR', '4 O''Donnell Ave, Myrtleford VIC 3737', 'Brown, J.', '03 9000 1005', false, 30)
on conflict (name) do nothing;

-- 600 carer devices (numeric serials) and 400 resident devices (alphanumeric).
insert into devices (serial_number, asset_tag, device_type, role, hardware_model)
select
  (5000000 + g)::text,
  'AT-C' || lpad(g::text, 5, '0'),
  'carer',
  (array['RN', 'EN', 'AIN', 'Carer', 'Allied Health', 'Physiotherapist'])[1 + (g % 6)],
  (array['iPad 9th Gen', 'iPad 10th Gen', 'Samsung Tab A8'])[1 + (g % 3)]
from generate_series(1, 600) g
on conflict (serial_number) do nothing;

insert into devices (serial_number, asset_tag, device_type, hardware_model)
select
  'RES-' || lpad(g::text, 5, '0') || chr(65 + (g % 26)),
  'AT-R' || lpad(g::text, 5, '0'),
  'resident',
  (array['iPad 9th Gen', 'Samsung Tab A8', 'Lenovo Tab M10'])[1 + (g % 3)]
from generate_series(1, 400) g
on conflict (serial_number) do nothing;
