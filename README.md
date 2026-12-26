# Đặt sân

Hệ thống đặt sân cầu lông/pickleball. Mục tiêu kỹ thuật chính: **hai người không bao giờ đặt được cùng một sân, cùng một giờ**, kể cả khi bấm cùng lúc.

## Tiến độ
- [x] Chặng 1: database chống trùng lịch và test đồng thời
- [ ] Chặng 2: API ASP.NET Core (đăng nhập, phân quyền, đặt/huỷ, trả 409 khi trùng)
- [ ] Chặng 3: giao diện Next.js, lịch sân cập nhật realtime
- [ ] Chặng 4: trang quản lý cho chủ sân
- [ ] Chặng 5: đưa lên mạng, dữ liệu demo, hoàn thiện README

## Chạy test
Cần Docker và Node.js 22 trở lên.

```bash
docker compose up -d
cd db-tests
npm ci
npm test
```

Có Postgres riêng thì đặt `TEST_DATABASE_URL`. Test **xoá schema `app`**, nên chỉ chạy khi tên database kết thúc bằng `_test`. Postgres đó cần `max_connections` trên 100.

## Tài liệu
- [Quyết định 1: vì sao chống trùng ở database](docs/01-chong-trung-lich.md)
