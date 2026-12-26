-- Dữ liệu mẫu để chạy thử. Chạy lại nhiều lần cũng không bị nhân đôi.
insert into app.venues (id, owner_id, name, listed) values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000001', 'Sân Bình Minh (mẫu)', true)
on conflict do nothing;
insert into app.courts (venue_id, name, hourly_price_vnd) values
  ('11111111-1111-1111-1111-111111111111', 'Cầu lông 1', 100000),
  ('11111111-1111-1111-1111-111111111111', 'Cầu lông 2', 100000),
  ('11111111-1111-1111-1111-111111111111', 'Pickleball 1', 150000)
on conflict do nothing;
