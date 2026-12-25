# SmartTutor LMS · Kiến trúc và UML

Chọn tên sơ đồ để mở ảnh SVG có thể phóng to. Mỗi sơ đồ tập trung vào một luồng. Sơ đồ lớp thể hiện các đối tượng cốt lõi. Xem [ERD](../erd/README.md) để tra toàn bộ 56 bảng.

| Sơ đồ | Nguồn | Đối chiếu |
|---|---|---|
| [Kiến trúc triển khai](01_architecture.svg) | [PlantUML](01_architecture.puml) | [start-lms.ps1](../../start-lms.ps1) |
| [Lớp nghiệp vụ học tập](02_class_learning.svg) | [PlantUML](02_class_learning.puml) | [models](../../backend/app/models) |
| [Ca sử dụng theo ba vai trò](03_usecase_diagram.svg) | [PlantUML](03_usecase_diagram.puml) | [main.py](../../backend/app/main.py) |
| [Hoạt động ghi danh và học tiếp](04_activity_diagrams.svg) | [PlantUML](04_activity_diagrams.puml) | [courses.py](../../backend/app/api/v1/courses.py) |
| [Trình tự đăng nhập, làm mới và thu hồi phiên](05_seq_01_auth_jwt.svg) | [PlantUML](05_seq_01_auth_jwt.puml) | [auth.py](../../backend/app/api/v1/auth.py) |
| [Trình tự RAG và truyền phản hồi](05_seq_02_ai_tutor_rag.svg) | [PlantUML](05_seq_02_ai_tutor_rag.puml) | [rag_pipeline.py](../../ai-service/pipelines/rag_pipeline.py) |
| [Trình tự xem trước và sinh đề](05_seq_03_ai_quiz_gen.svg) | [PlantUML](05_seq_03_ai_quiz_gen.puml) | [ai_quiz_gen.py](../../backend/app/api/v1/ai_quiz_gen.py) |
| [Trình tự xử lý tài liệu](05_sequence_diagrams.svg) | [PlantUML](05_sequence_diagrams.puml) | [media_worker.py](../../backend/app/media_worker.py) |
| [Trình tự hỏi theo mốc video](06_video_tutor.svg) | [PlantUML](06_video_tutor.puml) | [ai_tutor.py](../../backend/app/api/v1/ai_tutor.py) |
| [Trình tự làm bài có giới hạn thời gian](07_quiz_session.svg) | [PlantUML](07_quiz_session.puml) | [quiz.py](../../backend/app/api/v1/quiz.py) |
| [Hoạt động duyệt khóa học](08_course_review.svg) | [PlantUML](08_course_review.puml) | [course_service.py](../../backend/app/services/course_service.py) |
