-- Lõi đặt sân. Mọi thứ nằm trong schema "app": Supabase mặc định không mở schema này
-- ra REST API công khai, nên trình duyệt không thể gọi thẳng, phải đi qua API .NET.
create schema if not exists app;
create schema if not exists extensions;
-- Cho phép dùng "court_id =" chung một index GiST với "during &&".
create extension if not exists btree_gist with schema extensions;
set search_path = app, extensions, public;

create type app.booking_status as enum ('held', 'confirmed', 'cancelled', 'expired');

create table app.venues (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null,                       -- id người dùng Supabase Auth
  name       text not null check (length(trim(name)) > 0),
  timezone   text not null default 'Asia/Ho_Chi_Minh',
  open_time  time not null default '05:00',
  close_time time not null default '22:00',
  check (open_time < close_time)
);

create table app.courts (
  id               uuid primary key default gen_random_uuid(),
  venue_id         uuid not null references app.venues (id),
  name             text not null,
  hourly_price_vnd integer not null check (hourly_price_vnd >= 0),
  is_active        boolean not null default true,
  unique (venue_id, name)
);

create table app.bookings (
  id              uuid primary key default gen_random_uuid(),
  court_id        uuid not null references app.courts (id),
  user_id         uuid not null,
  during          tstzrange not null,             -- [bắt đầu, kết thúc)
  status          app.booking_status not null default 'held',
  hold_expires_at timestamptz,
  price_vnd       integer not null check (price_vnd >= 0),  -- giá chốt lúc đặt
  created_at      timestamptz not null default now(),

  -- coalesce: CHECK trả về NULL được coi là hợp lệ, nên phải chặn khoảng vô hạn rõ ràng.
  constraint valid_range check (
    coalesce(lower_inc(during) and not upper_inc(during)
      and upper(during) - lower(during) between interval '30 minutes' and interval '4 hours', false)
  ),
  constraint hold_has_expiry check ((status = 'held') = (hold_expires_at is not null)),

  -- TRÁI TIM CỦA HỆ THỐNG: cùng sân thì hai khoảng giờ còn hiệu lực không được giao nhau.
  constraint no_double_booking exclude using gist (
    court_id with =, during with &&
  ) where (status in ('held', 'confirmed'))
);
create index bookings_user_idx on app.bookings (user_id, created_at desc);

-- Lớp phòng thủ thứ hai: lỡ schema bị mở ra thì vẫn không đọc/ghi được gì.
alter table app.venues   enable row level security;
alter table app.courts   enable row level security;
alter table app.bookings enable row level security;

-- Giữ chỗ. Trả về booking nếu thành công, KHÔNG có dòng nào nếu giờ đã có người (API trả 409).
create function app.hold_slot(
  p_court_id uuid, p_user_id uuid, p_start timestamptz, p_end timestamptz,
  p_hold interval default interval '5 minutes'
) returns setof app.bookings
language plpgsql set search_path = app, extensions, pg_temp as $$
declare
  v_price integer;
begin
  select hourly_price_vnd into v_price from app.courts where id = p_court_id and is_active;
  if not found then
    raise exception 'court_not_found' using errcode = 'P0002';
  end if;

  -- Điều kiện của ràng buộc không được dùng giờ hiện tại, nên nhả chỗ quá hạn ngay tại đây.
  update app.bookings set status = 'expired', hold_expires_at = null
  where court_id = p_court_id and status = 'held'
    and during && tstzrange(p_start, p_end)
    and hold_expires_at <= clock_timestamp();

  -- ON CONFLICT DO NOTHING: người thua nhận kết quả rỗng, và các giao dịch không deadlock lẫn nhau.
  return query
  insert into app.bookings (court_id, user_id, during, status, hold_expires_at, price_vnd)
  values (p_court_id, p_user_id, tstzrange(p_start, p_end), 'held', clock_timestamp() + p_hold,
          round(v_price * extract(epoch from p_end - p_start) / 3600)::integer)
  on conflict do nothing
  returning *;
end $$;

-- Xác nhận: chỉ chủ của chỗ giữ, và chỉ khi còn hạn.
create function app.confirm_booking(p_booking_id uuid, p_user_id uuid)
returns setof app.bookings
language sql set search_path = app, extensions, pg_temp as $$
  update app.bookings set status = 'confirmed', hold_expires_at = null
  where id = p_booking_id and user_id = p_user_id
    and status = 'held' and hold_expires_at > clock_timestamp()
  returning *;
$$;

create function app.cancel_booking(p_booking_id uuid, p_user_id uuid)
returns setof app.bookings
language sql set search_path = app, extensions, pg_temp as $$
  update app.bookings set status = 'cancelled', hold_expires_at = null
  where id = p_booking_id and user_id = p_user_id and status in ('held', 'confirmed')
  returning *;
$$;

revoke execute on all functions in schema app from public;
reset search_path;
