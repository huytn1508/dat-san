-- Tài khoản database riêng cho API, chỉ có đúng quyền cần dùng.
-- Không dùng "postgres": API có lỗ hổng thì kẻ tấn công cũng không xoá bảng hay sửa giá sân được.
-- Migration không chứa mật khẩu. Sau khi chạy, đặt riêng: alter role datsan_api login password '...';
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'datsan_api') then
    create role datsan_api nologin;
  end if;
end $$;

grant usage on schema app to datsan_api;
grant select on app.venues, app.courts to datsan_api;
grant select, insert on app.bookings to datsan_api;
grant update (status, hold_expires_at) on app.bookings to datsan_api;  -- không sửa được giá, giờ, chủ
grant execute on all functions in schema app to datsan_api;

-- RLS đang bật nên phải cho phép rõ ràng. Quyền theo từng người dùng do API kiểm tra.
create policy api_read_venues on app.venues for select to datsan_api using (true);
create policy api_read_courts on app.courts for select to datsan_api using (true);
create policy api_bookings on app.bookings for all to datsan_api using (true) with check (true);
