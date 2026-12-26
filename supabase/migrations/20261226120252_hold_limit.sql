-- Mỗi người chỉ được giữ tối đa 2 chỗ chưa xác nhận cùng lúc, để không ai "ôm" hết giờ đẹp.
-- Đếm rồi mới thêm cũng dính lỗi tranh chấp như đặt trùng: một người gửi 100 yêu cầu cùng lúc
-- thì cả 100 đều đếm thấy 0. Vì vậy các yêu cầu của CÙNG một người phải xếp hàng (khoá theo người).
create or replace function app.hold_slot(
  p_court_id uuid, p_user_id uuid, p_start timestamptz, p_end timestamptz,
  p_hold interval default interval '5 minutes'
) returns setof app.bookings
language plpgsql set search_path = app, extensions, pg_temp as $$
declare
  c_max_holds constant integer := 2;
  v_price integer;
begin
  select hourly_price_vnd into v_price from app.courts where id = p_court_id and is_active;
  if not found then
    raise exception 'court_not_found' using errcode = 'P0002';
  end if;

  -- Khoá tự nhả khi giao dịch kết thúc. Người dùng khác không phải chờ.
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));
  if (select count(*) from app.bookings
      where user_id = p_user_id and status = 'held' and hold_expires_at > clock_timestamp()) >= c_max_holds then
    raise exception 'too_many_holds' using errcode = 'DS001';
  end if;

  update app.bookings set status = 'expired', hold_expires_at = null
  where court_id = p_court_id and status = 'held'
    and during && tstzrange(p_start, p_end)
    and hold_expires_at <= clock_timestamp();

  return query
  insert into app.bookings (court_id, user_id, during, status, hold_expires_at, price_vnd)
  values (p_court_id, p_user_id, tstzrange(p_start, p_end), 'held', clock_timestamp() + p_hold,
          round(v_price * extract(epoch from p_end - p_start) / 3600)::integer)
  on conflict do nothing
  returning *;
end $$;
