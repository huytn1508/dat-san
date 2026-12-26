# Đặt sân

Hệ thống đặt sân cầu lông/pickleball. Mục tiêu kỹ thuật chính: **hai người không bao giờ đặt được cùng một sân, cùng một giờ**, kể cả khi bấm cùng lúc.

## Tiến độ
- [x] Chặng 1: database chống trùng lịch và test đồng thời
- [x] Chặng 2a: API ASP.NET Core (kiểm token, đặt/xác nhận/huỷ, lịch công khai)
- [x] Chặng 2b: giới hạn 2 chỗ giữ mỗi người, database trên Supabase
- [ ] Chặng 2c: API đăng nhập bằng Supabase Auth thật
- [ ] Chặng 3: giao diện Next.js, lịch sân cập nhật realtime
- [ ] Chặng 4: trang quản lý cho chủ sân
- [ ] Chặng 5: đưa lên mạng, dữ liệu demo, hoàn thiện README

## Chạy test
Cần Docker, Node.js 22 trở lên và .NET SDK 10.

```bash
docker compose up -d

cd db-tests
npm ci
npm test

cd ../api
dotnet test
```

Test database **xoá schema `app`**, nên chỉ chạy khi tên database kết thúc bằng `_test` (đổi bằng `TEST_DATABASE_URL`). Test API tự tạo lại database `datsan_api_test` (đổi máy chủ bằng `TEST_PG`). Postgres cần `max_connections` trên 100.

## Chạy API
Tạo database để chạy thử (chỉ làm một lần):

```bash
docker compose exec db createdb -U postgres datsan_dev
docker compose exec db psql -U postgres -d datsan_dev -f /sql/migrations/20261226120231_booking_core.sql -f /sql/migrations/20261226120248_api_role.sql -f /sql/migrations/20261226120252_hold_limit.sql -f /sql/seed.sql
docker compose exec db psql -U postgres -c "alter role datsan_api login password 'dev-only'"
```

Đặt cấu hình (lưu ngoài thư mục dự án, không bị đưa lên GitHub), rồi chạy:

```bash
cd api/src/DatSan.Api
dotnet user-secrets set "ConnectionStrings:Db" "Host=127.0.0.1;Port=54329;Database=datsan_dev;Username=datsan_api;Password=dev-only"
dotnet user-secrets set "Supabase:Url" "https://<ma-project>.supabase.co"
dotnet run --launch-profile http
```

Mở `http://localhost:5080/venues`. Các đường dẫn `/bookings` cần token đăng nhập từ Supabase.

| Đường dẫn | Việc | Cần đăng nhập |
|---|---|---|
| `GET /venues` | Danh sách sân | |
| `GET /venues/{id}/schedule?date=2027-01-10` | Lịch trống/bận trong ngày | |
| `GET /bookings` | Đơn của tôi | Có |
| `POST /bookings` | Giữ chỗ 5 phút | Có |
| `POST /bookings/{id}/confirm` | Xác nhận | Có |
| `POST /bookings/{id}/cancel` | Huỷ | Có |

## Tài liệu
- [Quyết định 1: vì sao chống trùng ở database](docs/01-chong-trung-lich.md)
- [Quyết định 2: thiết kế API](docs/02-api.md)
