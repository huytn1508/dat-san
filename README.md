# Vào sân

[![CI](https://github.com/huytn1508/dat-san/actions/workflows/ci.yml/badge.svg)](https://github.com/huytn1508/dat-san/actions/workflows/ci.yml)

Đặt sân cầu lông, pickleball theo giờ. Lịch cập nhật trực tiếp, và **hai người không bao giờ đặt được cùng một giờ**, kể cả khi bấm cùng lúc.

**[Dùng thử ngay](https://datsancaulongvapickleball.vercel.app)**: vào "Đăng nhập", bấm "Dùng thử ngay", không cần email.

<p>
  <img src="docs/anh/may-tinh.png" alt="Lịch sân trên máy tính: ô tối đã đặt, ô sọc đang có người giữ, ô vàng đang chọn" width="68%">
  <img src="docs/anh/dien-thoai.png" alt="Lịch sân trên điện thoại với thẻ giữ chỗ đếm ngược 5 phút" width="27%">
</p>

> Thử điều thú vị nhất: mở trang ở một cửa sổ thường và một cửa sổ ẩn danh, bấm "Dùng thử ngay" ở cả hai, rồi giữ cùng một giờ. Muốn thử vai chủ sân thì vào mục "Chủ sân" và mở sân của riêng bạn.

## Bài toán
Cách làm quen thuộc là kiểm tra giờ còn trống rồi mới lưu. Khi nhiều người bấm cùng lúc, ai cũng thấy còn trống, và ai cũng lưu được.

| 100 yêu cầu cùng lúc vào một giờ | Số người đặt được |
|---|---|
| Kiểm tra trống rồi mới lưu | 93 đến 100 |
| Dự án này | **1** |

Cả hai dòng đều là test tự động, chạy lại mỗi lần đẩy code. Dự án dùng [exclusion constraint của Postgres](docs/01-chong-trung-lich.md), nên vẫn đúng khi API chạy nhiều bản.

## Kiến trúc
```mermaid
flowchart TB
  B["Trình duyệt<br/>Next.js, TypeScript"]
  A["API<br/>ASP.NET Core 10, Docker"]
  S["Supabase Auth<br/>và Realtime"]
  D[("Postgres 17")]
  B -- "đặt, xác nhận, huỷ" --> A
  A -- "tài khoản ít quyền" --> D
  B -- "đăng nhập" --> S
  A -. "kiểm chữ ký token" .-> S
  D -- "có thay đổi" --> S
  S -- "tín hiệu tải lại lịch" --> B
```

Web và API là hai project trên Vercel; API đặt ở Singapore, cùng khu vực với database.

## Điểm kỹ thuật chính
- **Chống trùng ở database**, không phải ở code. Bỏ `ON CONFLICT DO NOTHING` thì Postgres gặp deadlock khi tải cao; [tài liệu](docs/01-chong-trung-lich.md) ghi lại số đo.
- **Giữ chỗ 5 phút, tối đa 2 chỗ mỗi người.** Gửi 100 yêu cầu cùng lúc cũng không lách được.
- **Trang chủ sân có phân quyền.** Khoá giờ, huỷ đơn, đổi giá; database kiểm tra đúng chủ ở từng yêu cầu.
- **API dùng tài khoản database ít quyền.** Không xoá được bảng, không sửa thẳng được giá; có test xác nhận.
- **Lịch cập nhật trực tiếp mà không lộ ai đặt.** Kênh công khai chỉ gửi tín hiệu "có thay đổi".
- **Test ở ba tầng:** database, API, và trình duyệt thật trên khung máy tính lẫn điện thoại.

## Tài liệu quyết định
- [Quyết định 1: vì sao chống trùng ở database](docs/01-chong-trung-lich.md)
- [Quyết định 2: thiết kế API](docs/02-api.md)
- [Quyết định 3: giao diện và cập nhật trực tiếp](docs/03-giao-dien.md)
- [Quyết định 4: trang chủ sân](docs/04-chu-san.md)

## Chạy test
Cần Docker, Node.js 22 trở lên và .NET SDK 10.

```bash
docker compose up -d

cd db-tests
npm ci
npm test

cd ../api
dotnet test

cd ../web
npm ci
npm run test:e2e
```

Test giao diện mở Google Chrome thật, chạy với API và database thật; chỉ thay Supabase Auth bằng một máy chủ nhỏ cấp token cùng định dạng.

Test database **xoá schema `app`**, nên chỉ chạy khi tên database kết thúc bằng `_test` (đổi bằng `TEST_DATABASE_URL`). Test API tự tạo lại database `datsan_api_test` (đổi máy chủ bằng `TEST_PG`). Postgres cần `max_connections` trên 100.

## Chạy API
Tạo database để chạy thử (chỉ làm một lần):

```bash
docker compose exec db createdb -U postgres datsan_dev
docker compose exec db psql -U postgres -d datsan_dev -f /sql/migrations/20261226120231_booking_core.sql -f /sql/migrations/20261226120248_api_role.sql -f /sql/migrations/20261226120252_hold_limit.sql -f /sql/migrations/20261226123248_realtime.sql -f /sql/migrations/20261226140028_owner.sql -f /sql/seed.sql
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

## Chạy web
Để API chạy, mở thêm một terminal trong thư mục dự án:

```bash
cd web
npm ci
cp .env.example .env.local
npm run dev
```

Mở `http://localhost:3000`.

## Các đường dẫn của API
| Đường dẫn | Việc | Cần đăng nhập |
|---|---|---|
| `GET /venues` | Danh sách sân | |
| `GET /venues/{id}/schedule?date=2027-01-10` | Lịch trống/bận trong ngày | |
| `GET /bookings` | Đơn của tôi | Có |
| `POST /bookings` | Giữ chỗ 5 phút | Có |
| `POST /bookings/{id}/confirm` | Xác nhận | Có |
| `POST /bookings/{id}/cancel` | Huỷ | Có |
| `GET`, `POST /owner/venue` | Sân của tôi, mở sân | Có |
| `GET /owner/day?date=2027-01-10` | Đơn trong ngày | Chủ sân |
| `POST /owner/closures` | Khoá giờ | Chủ sân |
| `POST /owner/bookings/{id}/cancel` | Huỷ đơn, mở lại giờ | Chủ sân |
| `PUT /owner/courts/{id}/price` | Đổi giá | Chủ sân |

## Sẽ làm tiếp
- Thêm, đổi tên sân và nhiều chi nhánh cho một chủ.
- Nhắc lịch trước giờ chơi, thanh toán đặt cọc.
