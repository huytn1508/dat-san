# Quyết định 4: trang chủ sân

| Quyết định | Lý do | Đánh đổi |
|---|---|---|
| Giờ bảo trì nằm chung bảng với đơn đặt | Ràng buộc chống trùng tự lo cả khi chủ khoá giờ đúng lúc khách đang đặt | Bảng đơn có thêm cột `kind`, mỗi câu truy vấn phải nhớ phân biệt |
| Không lưu "vai trò chủ sân" trong token | Ai sở hữu sân nào do database trả lời ở từng yêu cầu, không tự nhận quyền được | Thêm một phép kiểm tra mỗi lần gọi |
| Đổi giá, huỷ đơn đi qua hàm `security definer` | API vẫn không có quyền sửa thẳng bảng giá; hàm luôn kiểm tra đúng chủ | Phần kiểm quyền nằm trong SQL |
| Đổi giá không đụng đơn cũ | Giá được chốt lúc đặt | Chủ sân không sửa giá hàng loạt được |
| Chủ sân thấy mã đơn, không thấy email khách | Đủ để đối chiếu khi khách tới, không lộ thông tin cá nhân | Chủ sân không tự liên hệ khách được |
| Sân tự mở không hiện ở trang chủ | Ai cũng mở sân được, nên tên lạ có thể lên trang chủ | Chủ sân phải tự gửi link |

## Test đáng xem
- 50 lần khoá giờ và 50 lần đặt sân cùng lúc vào một giờ: đúng một bên thắng, lặp 5 vòng.
- Chủ sân khác và khách thường đều nhận 404 khi thử khoá giờ, huỷ đơn hay đổi giá của sân không phải của mình.
