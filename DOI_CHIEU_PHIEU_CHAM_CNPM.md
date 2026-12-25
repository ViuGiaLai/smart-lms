# Đối chiếu đồ án Công nghệ phần mềm · SmartTutor LMS

Đợt kiểm tra 24/12/2026 theo phiếu chấm Đồ án CNPM của ĐH Đông Á. Đối chiếu kho mã tại 658b7b5 và các thay đổi trong phiên rà soát, dữ liệu Supabase và kiểm thử cục bộ. Chưa có hồ sơ họp, bảng công việc bên ngoài hoặc buổi bảo vệ để xác minh. Không suy ra điểm từ số tính năng.

| Chuẩn | Tối đa | Nhận định |
|---|---:|---|
| CLO1 · Scrum/Agile | 2,0 | Thiếu hồ sơ thực hiện theo Sprint |
| CLO2 · Phân tích và thiết kế | 2,5 | Có thiết kế cập nhật, cần xác nhận các chỉ tiêu phi chức năng |
| CLO3 · Lập trình và kiểm thử | 3,5 | Có sản phẩm và kiểm thử tự động, thiếu UAT và minh chứng trình diễn |
| CLO4 · Làm việc nhóm | 2,0 | Chưa xác minh được việc phân công và đóng góp theo người |

Phiếu yêu cầu tối thiểu **1,0 điểm ở từng CLO** và tổng từ 4,0. Mức A từ 8,5 đến 10, B từ 7,0 đến 8,4, C từ 5,5 đến 6,9, D từ 4,0 đến 5,4 và F dưới 4,0. Không tự chia đều điểm bên trong từng CLO.

## Đối chiếu 16 tiêu chí

| Tiêu chí | Minh chứng đã thấy | Việc cần hoàn tất |
|---|---|---|
| 1.1 Sprint và Product Backlog | Lịch sử Git có các đợt thay đổi chức năng | Nộp backlog có ưu tiên, tiêu chí nghiệm thu, Sprint Goal và phạm vi từng Sprint |
| 1.2 Daily, Review, Retrospective | Chưa có biên bản trong kho | Gắn biên bản, ghi chú hoặc liên kết thật theo từng Sprint |
| 1.3 Theo dõi và điều chỉnh tiến độ | Có mốc commit | Xuất bảng công việc và lịch sử điều chỉnh từ công cụ nhóm dùng |
| 1.4 Đánh giá, cải tiến | Có chuỗi sửa chức năng video | Đối chiếu vấn đề, quyết định và kết quả ở Sprint sau |
| 2.1 Yêu cầu chức năng và phi chức năng | [Đặc tả](Smart_LMS.md), [giao diện](SMART_LMS_PRODUCT_UI_SPEC.md) | Chốt phạm vi hiện hành, thiết bị, tải, thời gian phản hồi kỳ vọng và kết quả đo |
| 2.2 Use case, class, sequence, activity | [Bộ UML mới và đường dẫn mã triển khai](database/diagrams/README_DIAGRAMS.md) | Dùng các bản SVG mới khi trình chiếu |
| 2.3 Kiến trúc, CSDL | [Kiến trúc](database/diagrams/01_architecture.svg), [ERD 0051](database/erd/README.md), [kiểm kê](database/KIEM_KE.md) | Trình bày cách tách ảnh tạm, lịch sử và chỉ mục tài liệu |
| 3.1 Đáp ứng thiết kế | [Kiểm thử nghiệp vụ](backend/tests/test_lms_acceptance.py), API và UI chạy được | Xác nhận từng yêu cầu còn trong phạm vi, loại nội dung về chức năng đã gỡ khỏi bản thuyết minh nộp |
| 3.2 Chất lượng mã và version control | Phân lớp API, dịch vụ, models, migration và Git | Kèm bản phát hành đã kiểm thử, minh chứng review mã và chạy test tự động trên CI |
| 3.3 Unit, integration, user test | Có kết quả tự động bên dưới | Bổ sung biên bản người dùng, lỗi phát hiện và kiểm thử lại |
| 3.4 UX/UI | Có giao diện theo vai trò, bố cục học và gia sư | Kiểm tra thiết bị hẹp, đoạn chat dài, lỗi phụ đề và bàn phím với người dùng |
| 3.5 Trình bày, demo | [Hướng dẫn chạy](HUONG_DAN_CHAY.md) và kịch bản bên dưới | Chuẩn bị slide, video dự phòng và chạy thử đủ ba vai trò |
| 4.1 Phân công | Chưa tìm thấy bảng giao việc theo thành viên | Nộp danh sách người phụ trách, người kiểm tra và đầu ra |
| 4.2 Đóng góp cá nhân | 29 commit tại mốc rà soát, hai địa chỉ Git cùng tên hiển thị | Đối chiếu tài khoản với thành viên, PR, thiết kế, kiểm thử và tài liệu. Không quy số người từ email |
| 4.3 Trao đổi, phối hợp | Chưa có lịch sử trao đổi để xác minh | Gắn thảo luận, review chéo và quyết định xử lý bất đồng |
| 4.4 Trách nhiệm và deadline | Git có thời điểm hoàn thành, thiếu hạn giao | Đối chiếu hạn dự kiến, ngày nghiệm thu và xử lý trễ hạn |

Ưu tiên thu thập CLO1 và CLO4 vì mỗi chuẩn có ngưỡng riêng. Nếu không còn bằng chứng lịch sử, ghi rõ giới hạn. Không lập biên bản hồi tố như thể đã họp.

## Kết quả kiểm thử

| Phạm vi | Kết quả | Điều kiện |
|---|---|---|
| PostgreSQL thử nghiệm và API riêng | 94 đạt, 3 bỏ qua | Nâng cấp từ trống đến 0051, hạ về 0050, nâng lại 0051 và seed danh mục đào tạo. Ba ca hỏi gia sư không có AI trực tuyến |
| Đặc tả trên cấu hình đang chạy | 13 đạt | Chạy riêng tests/test_spec_gaps.py sau khi thêm kiểm tra bảng lưu trữ. Có phần trùng bộ backend nên không cộng tổng |
| AI Service | 32 đạt, 6 loại khỏi lượt chạy | pytest -m "not integration". Không đánh giá chất lượng mô hình trực tuyến |
| Frontend và tích hợp tiện ích bằng Node | 30 đạt | Không tính ba kịch bản trình duyệt workspace-actions, desktop-editor và tutor-actions |
| Kiểm tra dịch vụ | API, web, AI và worker phản hồi | start-lms.ps1 -CheckOnly kiểm tra tình trạng dịch vụ, chưa chứng minh toàn bộ thao tác UI |

Backend chạy bằng pytest tests -q -rs với LMS_QA_DATABASE=1 trên PostgreSQL và API thử nghiệm riêng. Không chạy bộ kiểm thử tạo dữ liệu trên Supabase đang sử dụng. Các cảnh báo thư viện còn tồn tại. Kết quả trên không thay thế nghiệm thu của người dùng.

## Kịch bản demo và nghiệm thu đề xuất

| Vai trò | Thao tác trên dữ liệu thử | Kết quả cần quan sát |
|---|---|---|
| Giảng viên | Tạo khóa, chương, bài video và gửi duyệt | Đúng giảng viên sở hữu và trạng thái phù hợp cấu hình duyệt |
| Quản trị | Khi bật duyệt, trả lại kèm lý do, nhận bản sửa và duyệt | Khóa chỉ mở công khai sau khi xuất bản |
| Học viên | Ghi danh, học một đoạn, rời trang và mở lại | Trở lại đúng khóa, bài và vị trí đã lưu |
| Học viên | Hỏi theo khung hình có dữ kiện nhìn thấy, so lại với video | Câu trả lời khớp nội dung và thời gian. Kiểm tra riêng ca AI không khả dụng |
| Học viên và giảng viên | Lưu nháp kiểm tra, nộp, xem kết quả | Đúng lượt làm, có kết quả, không ghi hai lần |
| Giảng viên khác | Thử sửa khóa ngoài phạm vi phụ trách | Hệ thống từ chối, dữ liệu không đổi |

Ghi cho từng ca ngày, người thử, thiết bị, phiên bản, kết quả thực tế, đạt/chưa đạt, minh chứng và mã lỗi. Chỉ ký nghiệm thu sau khi thử thật.
