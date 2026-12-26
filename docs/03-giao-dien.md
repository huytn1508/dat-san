# Quyết định 3: giao diện và cập nhật trực tiếp

## Lịch tự cập nhật thế nào
1. Có người giữ, xác nhận hoặc huỷ: trigger trong database gửi tín hiệu "có thay đổi" qua Supabase Realtime.
2. Mọi trình duyệt đang mở lịch của sân đó nhận tín hiệu, rồi **tự hỏi lại API**.

| Quyết định | Lý do | Đánh đổi |
|---|---|---|
| Tín hiệu rỗng, không kèm dữ liệu | Kênh công khai, ai cũng nghe được. Người ngoài gửi tín hiệu giả cũng chỉ làm trình duyệt tải lại lịch | Thêm một lần gọi API |
| Tải lại mỗi 30 giây làm dự phòng | Mạng công ty có thể chặn WebSocket | Tốn thêm chút lưu lượng |
| Hẹn giờ tải lại khi chỗ giữ hết hạn | Hết hạn không tạo thay đổi nào trong database, nên không có tín hiệu | |
| Giao diện vẫn có thể hiện lịch cũ trong tích tắc | Không sao: database mới là nơi quyết định. Người chậm hơn nhận `409` và được báo rõ | |

## Quyết định khác
- **Trình duyệt chỉ nói chuyện với Supabase để đăng nhập và nghe tín hiệu.** Dữ liệu đặt sân đi qua API .NET, nên luật chỉ viết ở một nơi.
- **Mọi giờ hiển thị theo múi giờ của sân**, kể cả khi khách đang ở nước khác.
- **Chưa đăng nhập vẫn chọn được giờ.** Giờ đã chọn được nhớ lại sau khi đăng nhập.
- **Mỗi ô giờ là một nút có tên đầy đủ**, ví dụ "Cầu lông 1, 18:00 đến 18:30, trống", để dùng được bằng bàn phím và trình đọc màn hình.

- **"Dùng thử ngay" dùng đăng nhập ẩn danh của Supabase**, không phải một tài khoản demo chung. Mỗi người xem có id riêng nên không thấy hay huỷ đơn của nhau. API không cần sửa gì vì token có cùng định dạng. Đánh đổi: ai cũng tạo được tài khoản thử, nên phải dựa vào giới hạn số lượt theo IP của Supabase.

## Tốc độ
Đo bằng Lighthouse, khung điện thoại, mạng 4G chậm giả lập, chạy trên máy test:

| Trang chủ | Trước | Sau |
|---|---|---|
| Nội dung chính hiện ra (LCP) | 3,8 giây | 0,8 giây |

- **Nguyên nhân chậm:** trình duyệt phải tải code, hỏi danh sách sân, rồi mới hỏi lịch. Giờ máy chủ web lấy sẵn danh sách sân và giữ 5 phút, khách thấy trang ngay.
- **Phần đang tải có sẵn khung** đúng kích thước, và font tạm được chỉnh cho vừa cỡ, nên trang ít bị giật.
- **API dịch sẵn ra mã máy** (ReadyToRun): khởi động từ khoảng 870 xuống 770 mili giây. Không nhiều, nhưng gần như miễn phí.

## Test
Playwright chạy trên khung máy tính và điện thoại. Test quan trọng nhất: hai trình duyệt bấm giữ cùng một giờ cùng lúc, một bên thấy đồng hồ đếm ngược, bên kia thấy thông báo đã có người đặt.
