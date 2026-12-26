# Quyết định 2: API ASP.NET Core

## Đường đi của một lần đặt sân
1. API kiểm tra token đăng nhập, lấy id người dùng **từ token**, không nhận id do trình duyệt gửi lên.
2. `BookingRules` kiểm tra luật: giờ mở cửa, tròn 30 phút, không đặt giờ đã qua, tối đa 30 ngày tới.
3. Gọi `app.hold_slot`. Database quyết định ai được. Người thua nhận `409 slot_taken`.
4. Người dùng có 5 phút để `confirm`, quá hạn thì nhận `409 hold_expired`.

## Vì sao làm vậy
| Quyết định | Lý do | Đánh đổi |
|---|---|---|
| API không hỏi trước "còn trống không" | Câu trả lời có thể sai ngay sau khi hỏi | Phải đọc kết quả từ database |
| Luật đặt sân là hàm thuần | Test được mọi giờ mà không cần database | Phải truyền giờ hiện tại vào |
| Viết SQL bằng Npgsql, không dùng EF Core | Phần khó nằm ở hàm Postgres, EF Core không giúp được nhiều | Tự viết phần đọc kết quả |
| Tài khoản database riêng `datsan_api` | API bị lỗi cũng không xoá bảng hay sửa thẳng giá được | Mỗi bảng mới phải cấp quyền |
| Kiểm token bằng khoá công khai (JWKS) | API không giữ bí mật có thể dùng để giả mạo người dùng | Project Supabase phải dùng khoá ký bất đối xứng |
| Đơn của người khác trả 404, không phải 403 | Không để lộ đơn đó có tồn tại | Khó dò lỗi hơn một chút |

## Bằng chứng
Test bật **hai bản API cùng lúc**, cho 100 người đặt cùng một giờ: đúng 1 người nhận `201`, 99 người nhận `409`. `lock` trong C# không làm được điều này, vì mỗi bản API có một `lock` riêng.

## Giới hạn 2 chỗ giữ mỗi người
Không giới hạn thì một người có thể ôm hết giờ đẹp. "Đếm rồi mới thêm" lại dính đúng lỗi tranh chấp của việc đặt trùng, nên `hold_slot` khoá theo người dùng (`pg_advisory_xact_lock`) trước khi đếm. Yêu cầu của cùng một người xếp hàng, người khác không bị ảnh hưởng. Test: một người gửi 100 yêu cầu cùng lúc vào 100 giờ khác nhau, đúng 2 yêu cầu thành công.

Đánh đổi: ai đó vẫn có thể lập nhiều tài khoản để giữ nhiều chỗ.

## Chưa làm
- Giới hạn số yêu cầu mỗi phút.
