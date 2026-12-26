-- Phần cho chủ sân: mở sân, khoá giờ, huỷ đơn, đổi giá.

-- Sân tự mở không hiện ở trang chủ; chủ sân gửi link cho khách. Tránh ai cũng đưa được tên lạ lên trang chủ.
alter table app.venues add column listed boolean not null default false;
update app.venues set listed = true where id = '11111111-1111-1111-1111-111111111111';
create unique index venues_one_per_owner on app.venues (owner_id);

-- Giờ bảo trì nằm CHUNG bảng với đơn đặt, nên ràng buộc no_double_booking tự chặn
-- cả trường hợp chủ khoá giờ đúng lúc khách đang đặt. Tách bảng riêng thì phải tự viết lại phần đó.
alter table app.bookings
  add column kind text not null default 'booking' check (kind in ('booking', 'maintenance')),
  add column note text check (length(note) <= 100),
  add column cancelled_by_venue boolean not null default false;

alter table app.bookings drop constraint valid_range;
alter table app.bookings add constraint valid_range check (
  coalesce(lower_inc(during) and not upper_inc(during)
    and upper(during) - lower(during) between interval '30 minutes'
      and case kind when 'maintenance' then interval '24 hours' else interval '4 hours' end, false)
);

-- Các hàm "security definer" chạy bằng quyền cao hơn API. Nhờ vậy API vẫn KHÔNG có quyền sửa thẳng
-- bảng giá hay đơn: chỉ sửa được qua đây, và ở đây luôn kiểm tra đúng chủ sân.
create function app.create_venue(p_owner_id uuid, p_name text, p_open time, p_close time)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  insert into app.venues (owner_id, name, open_time, close_time)
  values (p_owner_id, trim(p_name), p_open, p_close)
  on conflict (owner_id) do nothing returning id into v_id;
  if v_id is null then
    raise exception 'already_has_venue' using errcode = 'DS002';
  end if;
  insert into app.courts (venue_id, name, hourly_price_vnd) values
    (v_id, 'Cầu lông 1', 100000), (v_id, 'Cầu lông 2', 100000), (v_id, 'Pickleball 1', 150000);
  return v_id;
end $$;

create function app.set_court_price(p_court_id uuid, p_owner_id uuid, p_price integer)
returns setof app.courts language sql security definer set search_path = '' as $$
  update app.courts c set hourly_price_vnd = p_price
  from app.venues v
  where c.id = p_court_id and v.id = c.venue_id and v.owner_id = p_owner_id
  returning c.*;
$$;

create function app.owner_cancel(p_booking_id uuid, p_owner_id uuid)
returns setof app.bookings language sql security definer set search_path = '' as $$
  update app.bookings b set status = 'cancelled', hold_expires_at = null, cancelled_by_venue = true
  from app.courts c join app.venues v on v.id = c.venue_id
  where b.id = p_booking_id and c.id = b.court_id and v.owner_id = p_owner_id
    and b.status in ('held', 'confirmed') and upper(b.during) > clock_timestamp()
  returning b.*;
$$;

-- Khoá giờ. Không có dòng nào trả về nghĩa là giờ đó đang có đơn hoặc có người giữ.
create function app.close_court(p_court_id uuid, p_owner_id uuid, p_start timestamptz, p_end timestamptz, p_note text)
returns setof app.bookings language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from app.courts c join app.venues v on v.id = c.venue_id
                 where c.id = p_court_id and v.owner_id = p_owner_id) then
    raise exception 'court_not_found' using errcode = 'P0002';
  end if;
  update app.bookings set status = 'expired', hold_expires_at = null
  where court_id = p_court_id and status = 'held'
    and during && tstzrange(p_start, p_end) and hold_expires_at <= clock_timestamp();
  return query
  insert into app.bookings (court_id, user_id, during, status, price_vnd, kind, note)
  values (p_court_id, p_owner_id, tstzrange(p_start, p_end), 'confirmed', 0, 'maintenance', nullif(trim(p_note), ''))
  on conflict do nothing
  returning *;
end $$;

revoke execute on function app.create_venue(uuid, text, time, time), app.set_court_price(uuid, uuid, integer),
  app.owner_cancel(uuid, uuid), app.close_court(uuid, uuid, timestamptz, timestamptz, text) from public;
grant execute on function app.create_venue(uuid, text, time, time), app.set_court_price(uuid, uuid, integer),
  app.owner_cancel(uuid, uuid), app.close_court(uuid, uuid, timestamptz, timestamptz, text) to datsan_api;

-- Đổi giá cũng báo cho trình duyệt đang mở lịch.
create function app.announce_court() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if to_regprocedure('realtime.send(jsonb,text,text,boolean)') is not null then
    perform realtime.send('{}'::jsonb, 'changed', 'venue:' || new.venue_id, false);
  end if;
  return null;
end $$;
revoke execute on function app.announce_court() from public;
create trigger courts_announce after update of hourly_price_vnd on app.courts
  for each row execute function app.announce_court();
