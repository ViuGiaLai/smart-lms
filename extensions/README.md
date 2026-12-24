# Tiện ích video cho SmartTutor

## Dùng ngay trong bài học

Trên Chrome có sẵn YouTube Dubbing 4.8.1, tải lại bài học. Trong thanh dưới video, chọn **Cài đặt Dubbing** để mở popup của Chrome, chọn chế độ và bấm **Save Settings**. Dùng **Bật / tắt dịch và lồng tiếng** để điều khiển video. Tiện ích có thể yêu cầu đăng nhập riêng.

Bản Store có hai lệnh trên thanh bên `yd-sidebar` là `open-settings` và `start-dubbing`. Nút trong LMS dùng chính các lệnh đó. Khi có kết nối với khung YouTube, LMS ưu tiên điều khiển đúng video theo ID và hiển thị trạng thái do tiện ích trả về. Khi chỉ có thanh bên, Chrome không cung cấp cho trang trạng thái bên trong video nên nút hiển thị cả hai tác vụ. Các bộ chọn phụ thuộc vào phiên bản 4.8.1. Kiểm tra lại sau khi nâng phiên bản.

## Tạo gói dùng nội bộ

Từ thư mục gốc của dự án trên máy phát triển, chạy

```powershell
python extensions/package.py --dubbing "D:\Downloads\4.8.1_0"
```

Lệnh tạo hai ZIP trong `backend/extension_packages/`. API chỉ phục vụ hai tên gói cố định cho người dùng đăng nhập. Thư mục ZIP được loại khỏi Git. Chạy riêng `python extensions/package.py` để cập nhật gói Khung hình. Tham số tùy chọn `--screenshot "D:\Downloads\0.7.69.0_0"` tạo lại hàm chụp từ mã nguồn tiện ích đã cung cấp.

Đối với máy chưa có tiện ích, giải nén từng ZIP, vào `chrome://extensions/`, bật Developer mode và dùng Load unpacked với từng thư mục chứa manifest.json. Sau khi thay đổi mã, nạp lại tiện ích rồi tải lại trang học.

* Bản ZIP 4.8.1 bổ sung `dubbing-lms.js` để chuyển thao tác trực tiếp đến popup và `dubbing-embed.js` để điều khiển video trong iframe. Chỉ hỗ trợ localhost hoặc 127.0.0.1 cổng 3000. Dubbing 4.8.1 chạy bằng mã bên thứ ba và yêu cầu quyền rộng. Kiểm tra quyền phân phối trước khi triển khai ngoài môi trường nội bộ. Khi nâng phiên bản, kiểm tra lại nút điều khiển trong video nhúng.
* SmartTutor Khung hình chỉ nhận yêu cầu từ hai địa chỉ phát triển được liệt kê trong `smart-tutor-frame/frame.js`. Khi triển khai, thêm đúng origin HTTPS của LMS rồi đóng gói lại. Tránh dùng ký tự đại diện.
* Để kiểm tra, mở video YouTube trong bài học, bật tự chụp trong Gia sư AI, gõ câu hỏi và chờ video chuyển cảnh trước khi gửi. Đối chiếu ảnh xem trước, mốc nguồn trong câu trả lời và nội dung chỉ nhìn thấy trong ảnh. Thử bỏ ảnh và kiểm tra câu hỏi tiếp theo không dùng lại ảnh cũ.
