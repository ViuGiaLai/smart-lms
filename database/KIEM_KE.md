# Kiểm kê public trước khi chuyển phiên bản 0051

Đếm chính xác bằng COUNT(*) trước khi chuyển. Cột cuối là ví dụ tệp có nhắc tới model hoặc tên bảng ngoài thư mục models. Đây là kiểm tra tĩnh kết hợp đối chiếu router, bài kiểm thử và khóa ngoại. Số dòng có thể thay đổi khi sử dụng.

Ba nhóm đã ngừng có tuyến API theo [kiểm thử workspace](../backend/tests/test_workspace_paging.py), [tổ chức](../backend/tests/test_organizations.py) và [Discovery](../backend/tests/test_discovery_handoff.py). Sau khi chuyển, public còn 56 bảng, trong đó 20 bảng trống vẫn có chức năng. Bảng alembic_version theo dõi phiên bản.

## Chuyển sang lms_archive_0051

| Bảng | Dòng | FK trỏ đến trước khi chuyển | Tham chiếu |
|---|---:|---:|---|
| demo_earnings | 1 | 0 | Đã gỡ khỏi API |
| demo_finance_settings | 1 | 0 | Đã gỡ khỏi API |
| demo_orders | 1 | 4 | Đã gỡ khỏi API |
| demo_payments | 1 | 0 | Đã gỡ khỏi API |
| demo_payouts | 1 | 0 | Đã gỡ khỏi API |
| demo_refunds | 0 | 0 | Đã gỡ khỏi API |
| discovery_items | 9 | 0 | Đã gỡ khỏi API |
| discovery_jobs | 1 | 1 | Đã gỡ khỏi API |
| organization_members | 0 | 0 | Đã gỡ khỏi API |
| organization_posts | 0 | 0 | Đã gỡ khỏi API |
| organizations | 0 | 3 | Đã gỡ khỏi API |

## Giữ trong public

| Bảng | Dòng | FK trỏ đến trước khi chuyển | Tham chiếu |
|---|---:|---:|---|
| academic_catalog | 87 | 11 | [academic.py](../backend/app/api/v1/academic.py) |
| academic_profile_topics | 0 | 0 | [academic.py](../backend/app/api/v1/academic.py) |
| academic_profiles | 1 | 1 | [academic.py](../backend/app/api/v1/academic.py) |
| ai_message_feedback | 3 | 0 | [ai_tutor.py](../backend/app/api/v1/ai_tutor.py) |
| ai_usage_logs | 157 | 0 | [config.py](../backend/app/core/config.py) |
| alembic_version | 1 | 0 | Alembic |
| assignment_submissions | 0 | 0 | [completion.py](../backend/app/services/completion.py) |
| assignments | 34 | 2 | [main.py](../backend/app/main.py) |
| audit_logs | 67 | 0 | [audit_service.py](../backend/app/services/audit_service.py) |
| bank_question_versions | 0 | 1 | [question_bank.py](../backend/app/api/v1/question_bank.py) |
| bank_questions | 0 | 1 | [question_bank.py](../backend/app/api/v1/question_bank.py) |
| card_set_progress | 0 | 0 | [card_sets.py](../backend/app/api/v1/card_sets.py) |
| card_set_saves | 0 | 0 | [card_sets.py](../backend/app/api/v1/card_sets.py) |
| card_sets | 74 | 2 | [main.py](../backend/app/main.py) |
| chat_frames | 4 | 0 | [tutor_frame.py](../backend/app/services/tutor_frame.py) |
| chat_messages | 36 | 2 | [tutor_frame.py](../backend/app/services/tutor_frame.py) |
| class_grade_appeals | 0 | 0 | [gradebook.py](../backend/app/api/v1/gradebook.py) |
| class_grade_exemptions | 0 | 0 | [completion.py](../backend/app/services/completion.py) |
| class_grade_policies | 0 | 0 | [completion.py](../backend/app/services/completion.py) |
| class_meetings | 28 | 1 | [calendar.py](../backend/app/api/v1/calendar.py) |
| class_memberships | 1 | 0 | [completion.py](../backend/app/services/completion.py) |
| course_certificates | 0 | 0 | [completion.py](../backend/app/services/completion.py) |
| course_classes | 14 | 8 | [admin.py](../backend/app/api/v1/admin.py) |
| course_reviews | 1 | 0 | [review_service.py](../backend/app/services/review_service.py) |
| course_sections | 33 | 2 | [completion.py](../backend/app/services/completion.py) |
| courses | 81 | 18 | [main.py](../backend/app/main.py) |
| document_chunks | 595 | 0 | [lesson_review.py](../backend/app/services/lesson_review.py) |
| education_levels | 6 | 1 | [course_service.py](../backend/app/services/course_service.py) |
| email_changes | 0 | 0 | [auth.py](../backend/app/api/v1/auth.py) |
| enrollment_requests | 0 | 0 | [enrollment_service.py](../backend/app/services/enrollment_service.py) |
| enrollments | 13 | 1 | [completion.py](../backend/app/services/completion.py) |
| essay_gradings | 2 | 0 | [grading.py](../backend/app/api/v1/grading.py) |
| learning_categories | 25 | 2 | [course_service.py](../backend/app/services/course_service.py) |
| learning_events | 1697 | 0 | [ai_tutor.py](../backend/app/api/v1/ai_tutor.py) |
| lesson_materials | 3 | 0 | [main.py](../backend/app/main.py) |
| lesson_reviews | 74 | 0 | [lesson_review.py](../backend/app/services/lesson_review.py) |
| lessons | 245 | 9 | [main.py](../backend/app/main.py) |
| library_assets | 0 | 1 | [library.py](../backend/app/api/v1/library.py) |
| library_versions | 0 | 1 | [media_worker.py](../backend/app/media_worker.py) |
| meeting_attendance | 0 | 0 | [classes.py](../backend/app/api/v1/classes.py) |
| notifications | 3 | 0 | [main.py](../backend/app/main.py) |
| password_reset_tokens | 1 | 0 | [auth.py](../backend/app/api/v1/auth.py) |
| profile_change_requests | 0 | 0 | [academic.py](../backend/app/api/v1/academic.py) |
| progress | 19 | 0 | [main.py](../backend/app/main.py) |
| published_class_grades | 0 | 0 | [completion.py](../backend/app/services/completion.py) |
| quiz_questions | 154 | 0 | [ai_quiz_gen.py](../backend/app/api/v1/ai_quiz_gen.py) |
| quiz_sessions | 3 | 0 | [completion.py](../backend/app/services/completion.py) |
| quiz_submissions | 23 | 1 | [completion.py](../backend/app/services/completion.py) |
| quizzes | 50 | 5 | [main.py](../backend/app/main.py) |
| student_topic_mastery | 0 | 0 | [student.py](../backend/app/api/v1/student.py) |
| study_cards | 0 | 0 | [main.py](../backend/app/main.py) |
| study_prompts | 18 | 0 | [calendar.py](../backend/app/api/v1/calendar.py) |
| study_sources | 1 | 1 | [calendar.py](../backend/app/api/v1/calendar.py) |
| support_tickets | 0 | 0 | [admin.py](../backend/app/api/v1/admin.py) |
| user_avatar_objects | 1 | 0 | [avatars.py](../backend/app/api/v1/avatars.py) |
| users | 10 | 51 | [media_worker.py](../backend/app/media_worker.py) |
