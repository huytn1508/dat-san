-- Báo cho các trình duyệt đang mở lịch biết là "có thay đổi", qua Supabase Realtime.
-- Chỉ gửi tín hiệu rỗng: kênh này công khai nên không được chứa ai đặt, đặt giờ nào.
-- Trình duyệt nhận tín hiệu rồi tự hỏi lại API.
create function app.announce_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_venue uuid;
begin
  -- Postgres dùng cho test không có Supabase Realtime.
  if to_regprocedure('realtime.send(jsonb,text,text,boolean)') is not null then
    select venue_id into v_venue from app.courts where id = new.court_id;
    perform realtime.send('{}'::jsonb, 'changed', 'venue:' || v_venue, false);
  end if;
  return null;
end $$;
revoke execute on function app.announce_change() from public;

create trigger bookings_announce after insert or update of status on app.bookings
  for each row execute function app.announce_change();
