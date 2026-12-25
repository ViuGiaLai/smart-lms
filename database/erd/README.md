# ERD SmartTutor LMS · phiên bản 0051

Schema public sau khi dọn có **56 bảng, 465 cột, 107 khóa ngoại**. Trong đó 55 bảng ứng dụng và một bảng quản lý phiên bản Alembic. Không đưa 11 bảng đã ngừng sử dụng vào sơ đồ hệ thống hiện tại.

[Sơ đồ tổng thể DBML](schema.dbml) · [Cấu trúc SQL](schema.sql) · [SQL kiểm tra trên Supabase](../verify_0051.sql) · [UML](../diagrams/README_DIAGRAMS.md)

| Phân hệ | Bảng chính | Khóa ngoại đi ra | Chỉnh sửa |
|---|---:|---:|---|
| [Tài khoản và hồ sơ đào tạo](01_user_auth.svg) | 9 | 17 | [DBML](01_user_auth.dbml) |
| [Khóa học, bài học, ghi danh và chứng chỉ](02_course_structure.svg) | 10 | 20 | [DBML](02_course_structure.dbml) |
| [Lớp, lịch học, điểm danh, tiến độ và sự kiện](03_learning_activity.svg) | 6 | 14 | [DBML](03_learning_activity.dbml) |
| [Đề, phiên làm bài, bài tập và bảng điểm](04_quiz_assessment.svg) | 13 | 31 | [DBML](04_quiz_assessment.dbml) |
| [Gia sư, tài liệu, thẻ học và ôn tập](05_ai_features.svg) | 12 | 19 | [DBML](05_ai_features.dbml) |
| [Thư viện, hỗ trợ, thông báo, nhật ký và phiên bản](06_operations.svg) | 6 | 6 | [DBML](06_operations.dbml) |

Màu xanh chỉ bảng chính, màu vàng là bảng được tham chiếu từ nhóm khác. Mỗi nhóm chỉ vẽ khóa ngoại xuất phát từ bảng chính. Các bảng màu vàng lặp lại để đọc độc lập. PK, FK, UQ đánh dấu cột tham gia khóa chính, khóa ngoại, ràng buộc duy nhất. Dấu sao đánh dấu cột bắt buộc. Với khóa ghép, xem toàn bộ bộ cột trong DBML. Sơ đồ SVG rút gọn các cột mô tả.

## Tái tạo

Từ thư mục backend dùng môi trường đã cấu hình DATABASE_URL, chạy `venv\Scripts\python.exe ..\database\erd\export_schema.py`. Trình xuất đọc catalog PostgreSQL trong giao dịch chỉ đọc. Khi thêm hoặc bỏ bảng, cập nhật nhóm trong biến groups. Từ thư mục gốc chạy `java -jar plantuml.jar -charset UTF-8 -tsvg database/erd/*.puml database/diagrams/*.puml`. Bản hiện tại dùng PlantUML 1.2025.4.

SQL là bản mô tả bảng, khóa, ràng buộc, kiểu và chỉ mục, không bao gồm chính sách RLS, trigger, hàm, dữ liệu hoặc phân quyền. Dùng Alembic để triển khai. Các chỉ mục có điều kiện và biểu thức cần xem trong SQL.

## Dọn các mô-đun cũ

[Migration 0051](../../backend/alembic/versions/0051_retire_modules.py) chuyển 11 bảng sang `lms_archive_0051`. Sáu bảng demo thanh toán chứa 5 bản ghi, hai bảng Discovery chứa 10 bản ghi, ba bảng tổ chức cũ trống. Các khóa ngoại từ bảng lưu trữ đến bảng công khai vẫn có hiệu lực. Đây là vùng lưu trữ trong cùng database, không phải bản sao lưu độc lập. Không chạy lại mã cũ có create_all cho các mô-đun này.

Bộ thẻ hiện không còn liên kết tới organizations. Cột card_sets.org_id được giữ tương thích và bắt buộc NULL. Trường academic_profiles.organization_id tham chiếu academic_catalog và vẫn được dùng. Kiểm tra trước khi chuyển cho thấy toàn bộ 74 bộ thẻ có phạm vi lesson.

Nếu cần khôi phục ngay từ 0051, dừng các tiến trình ứng dụng, sao lưu rồi chạy `venv\Scripts\python.exe -m alembic downgrade 0050_chat_frames` trong backend. Không xóa schema lưu trữ. Khi phục hồi cần kiểm tra lại quyền Supabase trước khi mở dịch vụ.
