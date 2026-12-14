# SmartTutor LMS

## Bố cục và điều hướng

| Khu vực | Luồng sử dụng | Thành phần chính |
| --- | --- | --- |
| Công khai | Trang chủ → khám phá → chi tiết khóa học → đăng ký hoặc đăng nhập | Navbar, PublicShell, AuthModal |
| Học viên | Tổng quan → tiếp tục học → bài tập, kiểm tra → kết quả → chứng nhận | DashboardLayout, FilterWorkspace, VideoPlayer, ChatBox |
| Giảng viên | Tổng quan → tạo hoặc mở khóa học → chương, bài giảng và bài tập → chấm điểm | CurriculumEditor, AssignmentsPanel, ClassGradebook |
| Quản trị | Tổng quan → công việc cần xử lý → tài khoản, lĩnh vực, lớp, kiểm duyệt hoặc hồ sơ | DashboardSidebar, QuickNav, ActionDialog |
| Tài khoản | Ảnh đại diện → hồ sơ, thông báo hoặc bảo mật | AccountActions, Profile |
| Giao dịch | Đơn hàng → giao dịch → yêu cầu và quyết định hoàn tiền mô phỏng | Finance, ActionDialog |

Menu và tìm chức năng bằng Ctrl K dùng cùng danh sách theo vai trò trong `getNavSections`. Khi thêm đường dẫn, kiểm tra cả middleware, quyền API và liên kết trực tiếp. Quyền truy cập do backend quyết định.

## Quy chuẩn

- Dùng biến màu trong `app/globals.css` và thang màu trong `tailwind.config.js`. Nút chính dùng primary, trợ lý dùng ai, thao tác nguy hiểm dùng destructive. Font Be Vietnam Pro tải từ gói nội bộ.
- Sidebar rộng 232 px hoặc 72 px khi thu gọn. Dưới 1024 px dùng menu trượt. Header của khu vực đăng nhập cao 56 px. Khối có thanh công cụ cố định cần chừa khoảng cách cho liên kết nội trang.
- Dùng FilterWorkspace cho màn hình danh sách có bộ lọc riêng. Đặt bộ lọc phía trên danh sách. Dưới 768 px, người dùng có thể mở và thu bộ lọc. Dùng hộp chọn cho danh mục dài để tránh đặt hai menu dọc cạnh nhau.
- Dùng chữ 14 px cho nội dung thông thường, 12 px cho nhãn phụ, 13–14 px cho bảng, 20–24 px cho tiêu đề trang nghiệp vụ. Trên điện thoại, giữ chữ trong ô nhập ở 16 px theo cỡ trình duyệt mặc định.
- Bảng rộng cuộn trong vùng chứa. Danh mục hồ sơ chuyển thành từng dòng trên điện thoại để luôn nhìn thấy nút chỉnh sửa.
- Biểu mẫu dùng Dialog hoặc trang soạn thảo. Xác nhận, nhập lý do và thông báo dùng confirmAction, requestReason và showNotice trong `components/ui/action-dialog.tsx`. Chờ kết quả trước khi gửi API.
- Khi sửa một dòng trong danh sách, dùng `EditorDialog` để mở đúng dữ liệu, giữ vị trí cuộn và trả tiêu điểm về nút vừa bấm. Với phần mở rộng tại chỗ, dùng `Reveal`. Giữ nội dung khi lưu lỗi và chỉ báo thành công sau khi máy chủ xác nhận.

## Kiểm tra khi thay đổi

1. Chạy `npm ci`, `npm run type-check` và `npm run build` trong thư mục frontend. Chờ build kết thúc rồi mới chạy `npm run start -- -H 127.0.0.1 -p 3000`. Dừng bản production cũ trước khi ghi lại thư mục .next.
2. Kiểm tra giao diện sáng và tối, bàn phím, Escape, menu thu gọn, liên kết có tham số và bộ lọc trên điện thoại, tablet, laptop.
3. Kiểm tra riêng dữ liệu trống, đang tải, lỗi, dữ liệu dài, quyền bị từ chối và các màn hình cần dữ liệu cụ thể như bài thi đang làm hoặc chứng nhận đủ điều kiện.
4. Khi cần quay về bản trước, triển khai lại trọn bộ frontend đã lưu cùng phiên bản package-lock. Không trộn các tệp tĩnh từ hai bản build.

### Kiểm thử thao tác trên Chrome

Chạy frontend ở `127.0.0.1:3000` và API kiểm thử ở máy cục bộ. Dùng tài khoản giảng viên kiểm thử có sẵn lớp. Khai báo email và mật khẩu bằng biến môi trường `LMS_QA_EMAIL` và `LMS_QA_PASSWORD`. Nếu cần chuyển các yêu cầu từ cổng 8000 sang API kiểm thử, đặt `LMS_QA_PORT` bằng số cổng tương ứng.

Trong thư mục frontend, chạy `npm install --no-save --package-lock=false playwright-core` nếu môi trường chưa có thư viện này, sau đó chạy `node --test tests/workspace-actions.cjs`. Kiểm thử mở và hủy các hộp thoại ở độ rộng 375 và 1380 px, kiểm tra đúng tên lớp, tiêu điểm bàn phím và vị trí cuộn. Thử cả nút Hủy và phím Escape. Kiểm thử không bấm lưu hoặc xác nhận đổi mã.
