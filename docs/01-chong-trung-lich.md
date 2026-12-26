# Quyết định 1: chống trùng lịch ở database

## Vấn đề
Cách làm tự nhiên là hỏi "giờ này trống không?", nếu trống thì lưu. Giữa hai bước đó, người khác cũng có thể hỏi và cũng thấy trống. Test đối chứng trong `db-tests` tái hiện lỗi này: gần như cả 100 yêu cầu cùng "đặt được" một giờ.

## Lựa chọn
| Cách | Vì sao chọn / không chọn |
|---|---|
| `lock` trong code C# | Chỉ đúng khi API chạy một bản; chạy hai bản là hỏng |
| Khoá dòng của sân (`SELECT ... FOR UPDATE`) | Đúng, nhưng mọi chỗ ghi dữ liệu đều phải nhớ khoá |
| Unique trên (sân, giờ bắt đầu) | Không bắt được 18:00-19:00 chồng lên 18:30-19:30 |
| **Exclusion constraint** | Database tự chặn mọi khoảng giao nhau, dù ghi từ đâu. **Đã chọn** |

## Chi tiết đáng nhớ
- **Khoảng `[bắt đầu, kết thúc)`**: 18-19h và 19-20h không tính là chồng nhau.
- **Giữ chỗ quá hạn**: điều kiện của ràng buộc không dùng được giờ hiện tại, nên `hold_slot` chuyển chỗ quá hạn sang `expired` trước khi thêm chỗ mới.
- **`ON CONFLICT DO NOTHING`**: người thua nhận kết quả rỗng để API trả 409, không phải bắt lỗi. Quan trọng hơn, nó tránh deadlock: khi bỏ dòng này và chạy bộ test 10 lần, Postgres ghi nhận 54 deadlock vì các giao dịch chờ lẫn nhau lúc kiểm tra ràng buộc. Khi có nó, chạy 40 lần không gặp deadlock nào.

## Đánh đổi
- Phụ thuộc vào Postgres, khó chuyển sang database khác.
- Một phần logic nằm trong SQL, nên phải có test chạy trên Postgres thật.
- Chỗ quá hạn vẫn mang trạng thái `held` cho tới khi có người đặt đè lên, nên màn hình lịch phải tự lọc theo `hold_expires_at`.
