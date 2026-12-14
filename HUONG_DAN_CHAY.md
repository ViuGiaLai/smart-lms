# Hướng dẫn khởi chạy SmartTutor LMS

Hệ thống chạy **3 service riêng**, không dùng Docker:

| Service | Cổng | Thư mục |
|---|---|---|
| Frontend (Next.js 14) | `3000` | `frontend` |
| Backend (FastAPI) | `8000` | `backend` |
| AI Service (FastAPI) | `8001` | `ai-service` |

Cơ sở dữ liệu là **PostgreSQL + pgvector trên Supabase (remote)**, không cần chạy PostgreSQL local. Redis là tùy chọn; nếu không có, backend vẫn chạy.

---

## 1. Chuẩn bị biến môi trường

### `backend/.env`
```env
DATABASE_URL=postgresql+asyncpg://<user>:<password>@<host>:5432/<database>
SECRET_KEY=<chuỗi bí mật>
AI_SERVICE_URL=http://127.0.0.1:8001
AI_SERVICE_INTERNAL_KEY=<khớp INTERNAL_API_KEY của AI service>

CLOUDINARY_CLOUD_NAME=<cloud name>
CLOUDINARY_API_KEY=<api key>
CLOUDINARY_API_SECRET=<api secret>

R2_ENDPOINT=<endpoint S3-compatible>
R2_BUCKET=<bucket>
R2_ACCESS_KEY_ID=<access key>
R2_SECRET_ACCESS_KEY=<secret key>
R2_PUBLIC_BASE_URL=<chỉ nhập hostname cũ nếu có URL công khai trong database>
R2_SIGNED_URL_EXPIRE_SECONDS=900

Bucket R2 phải tắt truy cập công khai, kể cả hostname cũ. Giữ hostname cũ trong
`R2_PUBLIC_BASE_URL` nếu database còn liên kết cần đọc qua URL có chữ ký.
Tệp dev lưu trên đĩa cần được chuyển vào R2 trước khi đưa hệ thống lên production.

Nếu chạy backend thủ công, mở thêm một terminal tại thư mục `backend` để xử lý tài liệu đã đưa vào hàng đợi:

```powershell
.\venv\Scripts\python.exe -m app.media_worker
```

Với Docker Compose, tiến trình này nằm trong service `media-worker`.

Bật kiểm duyệt khóa học với `REQUIRE_COURSE_REVIEW=true`. Giảng viên gửi duyệt
và quản trị viên xuất bản hoặc trả về bản nháp kèm lý do. Bật thanh toán mô phỏng
trên database riêng của bản demo với `ENVIRONMENT=demo` và `ALLOW_DEMO_CHECKOUT=true`.
Backend từ chối checkout mô phỏng ở các môi trường khác.

SmartTutor LMS phục vụ tự học và đào tạo bổ trợ cho sinh viên đại học, cao đẳng,
ưu tiên học liệu CNTT và hỗ trợ mở rộng đa ngành. Giảng viên chọn khóa công khai
miễn phí, khóa bổ trợ có học phí Demo hoặc khóa nội bộ. Với khóa nội bộ đã xuất
bản, mở trang quản lý để ghi danh sinh viên bằng email tài khoản hiện có.

Trang quản lý khóa học có mục **Chương và thứ tự bài học** và **Bài tập thực hành**.
Bài thực hành nhận văn bản hoặc URL mã nguồn HTTPS, áp dụng hạn nộp và số lần nộp.
Sinh viên xem điểm và nhận xét ở trang chi tiết khóa học đã ghi danh. Admin xem
lịch sử thay đổi trong mục **Nhật ký hoạt động**.

# Hạn mức AI theo người/ngày (đặt 0 để tắt)
AI_TUTOR_DAILY_LIMIT=80
AI_QUIZ_DAILY_LIMIT=40
AI_GRADING_DAILY_LIMIT=60

# Tự chuyển học liệu kẹt queued/processing quá hạn sang failed khi khởi động
MATERIAL_STUCK_MINUTES=45
```

### `ai-service/.env`
```env
DATABASE_URL=postgresql+asyncpg://<user>:<password>@<host>:5432/<database>
GOOGLE_API_KEY=<Gemini API key>
GEMINI_API_KEY=<Gemini API key>
GROQ_API_KEY=<tùy chọn, dùng khi Gemini lỗi>
INTERNAL_API_KEY=<khớp AI_SERVICE_INTERNAL_KEY của backend>

RAG_CONTEXT_NEIGHBORS=1
RAG_MAX_CONTEXT_CHUNKS=9
```

### `frontend/.env.local`
```env
NEXT_PUBLIC_API_URL=http://127.0.0.1:8000
```

### Hồ sơ và lớp học

- Chạy `python -m alembic upgrade head` trong backend trước khi khởi động bản mới.
  Migration `0026_academic_profiles` và `0027_classes_email_change` bổ sung bảng
  và giữ dữ liệu hồ sơ cũ. Tạo bản sao lưu PostgreSQL trước khi phát hành.
- Trong **Danh mục đào tạo**, Admin khai báo trường, khoa, ngành, bộ môn, học hàm,
  học vị, chuyên môn và năm học, học kỳ. Danh mục mới ban đầu trống.
  Admin xử lý yêu cầu tại mục **Xác minh hồ sơ**.
- Ảnh đại diện dùng bucket R2 đã cấu hình. Khi chưa có R2, backend lưu ảnh ở
  `MEDIA_ROOT`. Cấu hình `API_PUBLIC_URL` là địa chỉ API mà trình duyệt truy cập
  được và dùng storage bền vững khi triển khai.
- Đổi email yêu cầu SMTP hoạt động và `FRONTEND_URL` đúng địa chỉ truy cập công
  khai. Liên kết xác minh hết hạn sau 30 phút. Xác minh thành công thu hồi các
  phiên và liên kết đặt lại mật khẩu trước đó.
- Giảng viên tạo lớp từ khóa học mình phụ trách và chọn học kỳ đã được Admin
  tạo. Mã mời chỉ hiển thị khi tạo hoặc đổi mã. Lớp nhận học viên khi khóa
  đã xuất bản và lớp còn mở ghi danh. Trường hợp khóa trả phí, học viên phải
  ghi danh vào khóa trước.

### Ngân hàng câu hỏi, kho học liệu và lịch học

- Migration `0028_learning_resources` thêm hai cặp bảng quản lý phiên bản và
  bổ sung mốc mở/đóng vào đề kiểm tra. Các trường mới liên kết với đề hoặc học
  liệu cũ đều có thể để trống. Chạy migration trước khi khởi động backend và
  Worker. Sao lưu PostgreSQL và kho tệp trước khi triển khai. Hạ migration
  sẽ bỏ các bản ghi ngân hàng, lịch đề và phiên bản tạo ở bản mới.
- **Ngân hàng câu hỏi** ở `/question-bank` dùng `/api/v1/question-bank`.
  Câu đã duyệt được chọn khi tạo đề. Đề sao chép nội dung và lưu tham chiếu
  tới phiên bản tại thời điểm tạo. Đề đã có lượt làm được bảo vệ khi sửa lịch,
  quy tắc chấm hoặc xóa. Có thể đặt lịch cho đề hiện có trong **Đề kiểm tra**.
- **Kho học liệu dùng chung** ở `/resource-library` dùng `/api/v1/library`.
  Khi gắn PDF, DOCX hoặc PPTX, hệ thống dùng lại tệp của phiên bản đã chọn.
  Worker lập chỉ mục theo bài học. Phiên bản mới giữ các bài đang gắn bản cũ.
  Để đổi phiên bản ở một bài, gỡ tài liệu tại **Học liệu trong bài** để xóa
  vector cũ, rồi gắn phiên bản mới. Theo dõi hoặc thử lại trạng thái tại đó.
  Khi chạy cục bộ, tệp kho nằm ở thư mục cùng cấp với `MEDIA_ROOT`, có hậu tố
  `-private`. Sao lưu thư mục này nếu chưa dùng R2.
- **Lịch học** ở `/calendar` dùng `GET /api/v1/calendar?start=YYYY-MM-DD&end=YYYY-MM-DD`
  với ngày kết thúc loại trừ. Lịch hiển thị mốc lớp, hạn nộp bài và giờ mở/đóng
  đề theo quyền tài khoản và múi giờ UTC+7.
- Để đo RAG và đối chứng cùng mô hình, chuẩn bị CSV với các cột `lesson_id`,
  `question`, `expected_keywords`, `scope` và chỉ dùng học liệu được phép gửi
  tới nhà cung cấp. Chạy trong `ai-service` với database thử nghiệm:

  ```powershell
  python evaluate_rag_v2.py --dataset eval_dataset.csv --top-k 4 --compare-direct --out benchmark.md
  ```

  Giữ nguyên câu hỏi và mô hình giữa các lần đo. Để kiểm tra kích thước chunk,
  lập chỉ mục lại học liệu trong database thử nghiệm với từng cấu hình.

---

## 2. Cài đặt lần đầu

```powershell
# Backend
cd D:\all_my_project\smart-lms\backend
python -m venv venv
.\venv\Scripts\python.exe -m pip install -r requirements.txt
.\venv\Scripts\python.exe -m alembic upgrade head

# AI Service
cd D:\all_my_project\smart-lms\ai-service
python -m venv venv
.\venv\Scripts\python.exe -m pip install -r requirements.txt

# Frontend
cd D:\all_my_project\smart-lms\frontend
npm install
```

---

## 3. Khởi chạy (3 cửa sổ PowerShell)

### Backend — cổng 8000
```powershell
cd D:\all_my_project\smart-lms\backend
.\venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```
- Swagger: `http://127.0.0.1:8000/api/v1/docs`
- Health: `http://127.0.0.1:8000/health`

### AI Service — cổng 8001
```powershell
cd D:\all_my_project\smart-lms\ai-service
.\venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8001
```
- Health: `http://127.0.0.1:8001/health`

### Frontend — cổng 3000
```powershell
cd D:\all_my_project\smart-lms\frontend
npm run dev
```
- Giao diện: `http://127.0.0.1:3000`

Chạy production sau khi build:
```powershell
npm run build
npm run start
```

---

## 4. Đường dẫn chính

| Màn hình | URL |
|---|---|
| Trang chủ / danh mục khóa học | `http://127.0.0.1:3000` |
| Đăng nhập | `http://127.0.0.1:3000/login` |
| Học bài + Gia sư AI | `http://127.0.0.1:3000/courses/<id>/learn` |
| Bàn làm việc giảng viên | `http://127.0.0.1:3000/instructor-dashboard` |
| Phân tích học tập (giảng viên) | `http://127.0.0.1:3000/instructor/analytics` |
| Sinh đề trắc nghiệm | `http://127.0.0.1:3000/quiz/generate` |
| Quản trị | `http://127.0.0.1:3000/admin-dashboard` |
| API Backend | `http://127.0.0.1:8000/api/v1/docs` |
| API AI Service | `http://127.0.0.1:8001/docs` |

---

## 5. Migration

```powershell
cd D:\all_my_project\smart-lms\backend

# Xem revision hiện tại
.\venv\Scripts\python.exe -m alembic current

# Database trống: tạo toàn bộ schema
.\venv\Scripts\python.exe -m alembic upgrade head

# Database đã có bảng từ trước: đánh dấu baseline
.\venv\Scripts\python.exe -m alembic stamp head

# Sinh migration mới
.\venv\Scripts\python.exe -m alembic revision --autogenerate -m "mô tả thay đổi"
.\venv\Scripts\python.exe -m alembic upgrade head
```

Migration hiện tại: `0017_learning_events_ai_feedback`.
Bảng `document_chunks` (vector store) do AI Service quản lý nên không nằm trong migration của backend.

---

## 6. Script vận hành

Chạy trong `backend`:

```powershell
# Import lớp từ CSV (chạy không có --apply là chế độ xem trước)
.\venv\Scripts\python.exe -m scripts.import_class --csv danh_sach.csv --course-id 81
.\venv\Scripts\python.exe -m scripts.import_class --csv danh_sach.csv --course-id 81 --apply

# Chuyển khóa demo sang draft (chạy không có --apply là chế độ xem trước)
.\venv\Scripts\python.exe -m scripts.mark_demo_courses
.\venv\Scripts\python.exe -m scripts.mark_demo_courses --apply

# Phục hồi học liệu kẹt queued/processing
.\venv\Scripts\python.exe -m scripts.recover_stuck_materials

# Cách ly học liệu sai chủ đề, gỡ khỏi kho tri thức AI
.\venv\Scripts\python.exe -m scripts.quarantine_materials --material-id 2 --reason "Tệp không khớp bài học"
.\venv\Scripts\python.exe -m scripts.quarantine_materials --material-id 2 --reason "Tệp không khớp bài học" --apply
```

Chạy trong `ai-service`:

```powershell
# Kiểm tra provenance toàn bộ chunk
.\venv\Scripts\python.exe check_provenance.py

# Nạp transcript bài giảng còn thiếu vào pgvector
.\venv\Scripts\python.exe ingest_lesson_transcript.py --lesson-id 232 --apply
.\venv\Scripts\python.exe ingest_lesson_transcript.py --missing-only --apply

# Đánh giá RAG
.\venv\Scripts\python.exe evaluate_rag_v2.py --dataset eval_dataset_pilot.csv --top-k 4 --out BENCHMARK_RAG_V2.md
```

---

## 7. Kiểm tra nhanh sau khi khởi động

```powershell
Invoke-RestMethod http://127.0.0.1:8000/health
Invoke-RestMethod http://127.0.0.1:8001/health
Invoke-WebRequest http://127.0.0.1:3000 -UseBasicParsing | Select-Object StatusCode
```

Kỳ vọng: backend `{"status":"ok"}`, AI service `{"status":"healthy"}`, frontend `200`.

Nếu Gemini hết hạn mức ngày, pipeline tự chuyển sang Groq (khi có `GROQ_API_KEY`); log sẽ có `429` từ Gemini nhưng câu trả lời vẫn trả về.

---

## 8. Lỗi thường gặp

| Hiện tượng | Nguyên nhân thường gặp | Cách xử lý |
|---|---|---|
| Backend báo lỗi kết nối DB | `DATABASE_URL` sai hoặc Supabase chặn IP | Kiểm tra chuỗi kết nối, thêm IP vào allowlist |
| Gia sư AI trả lời "chưa có nội dung" | Bài chưa có chunk trong `document_chunks` | Chạy `ingest_lesson_transcript.py --lesson-id <id> --apply` hoặc tải tài liệu đúng |
| Học liệu mới tải mãi `queued/processing` | Tác vụ nền bị ngắt | Khởi động lại backend để `recover_stuck_materials` chuyển sang `failed`, rồi tải lại |
| `429` khi đăng nhập | Rate limit 10 request/phút/IP | Chờ 60 giây rồi thử lại |
| `429` khi gọi AI | Hết hạn mức ngày của người dùng | Chờ 00:00 UTC hoặc tăng biến `AI_*_DAILY_LIMIT` |
| Link học liệu hết hạn | Signed URL đã hết hạn | Tải lại danh sách học liệu để lấy URL mới |

## Frontend và tệp CSS/JavaScript của Next.js

`npm run dev` dùng thư mục `.next-dev`. `npm run build` và `npm run start`
dùng `.next`. Khi cập nhật bản chạy bằng `npm run start`, dừng frontend cũ
trước khi ghi đè bản build, hoặc build trong thư mục triển khai riêng rồi
chuyển sang bản mới. HTML và các tệp `/_next/static/` phải thuộc cùng một bản.

Đăng nhập và đăng ký mở trong hộp thoại. Các URL cũ `/login` và `/register`
chuyển hướng tới hộp thoại trên trang chủ.

## Sao lưu và diễn tập phục hồi trên PostgreSQL

Dùng bộ công cụ PostgreSQL cùng phiên bản chính với máy chủ. Đặt thông tin kết nối trong cấu hình dịch vụ PostgreSQL hoặc tệp mật khẩu của người vận hành. Ví dụ dưới đây dùng tên dịch vụ `lms_source` và `lms_restore_test`. Dịch vụ thứ hai phải trỏ đến một database **trống, dành riêng cho kiểm thử phục hồi**, có các extension mà hệ thống đang dùng, gồm pgvector.

Trong cửa sổ bảo trì, tạm dừng các tiến trình ghi dữ liệu gồm backend, AI và worker. Sao lưu database và kho học liệu trong cùng cửa sổ thời gian. Lưu bản sao tại nơi có mã hóa và giới hạn quyền đọc.

```powershell
$archive = Join-Path $backupDirectory ("smarttutor-" + (Get-Date -Format yyyyMMdd-HHmmss) + ".dump")
pg_dump --dbname="service=lms_source" --format=custom --file=$archive
if ($LASTEXITCODE -ne 0) { throw "Sao lưu PostgreSQL thất bại" }
pg_restore --list $archive | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Không đọc được danh mục trong bản sao" }
Get-FileHash -Algorithm SHA256 -LiteralPath $archive
```

Đặt `$backupDirectory` thành thư mục sao lưu đã tạo. Nếu dùng kho cục bộ, sao chép cả thư mục media công khai và riêng tư theo cấu hình backend. Nếu dùng R2, lưu danh sách khóa đối tượng và bản sao nội dung tương ứng. Ghi lại thời điểm, revision Alembic, phiên bản mã nguồn và mã kiểm tra của bản sao. Sau khi hoàn tất, mở lại các dịch vụ nguồn.

```powershell
pg_restore --dbname="service=lms_restore_test" --no-owner --no-acl --single-transaction --exit-on-error $archive
if ($LASTEXITCODE -ne 0) { throw "Phục hồi PostgreSQL thất bại" }
psql "service=lms_restore_test" -c "SELECT version_num FROM alembic_version"
psql "service=lms_restore_test" -c "SELECT count(*) FROM enrollments"
```

Phục hồi kho học liệu vào vị trí thử nghiệm và trỏ bản ứng dụng kiểm thử tới database và kho đó. Đối chiếu số khóa, lượt ghi danh, bài nộp, điểm công bố với số liệu ở thời điểm sao lưu. Đăng nhập ba vai trò, tải thử một tài liệu riêng tư bằng tài khoản có quyền và kiểm tra kết quả chấm của một lớp. Ghi thời gian phục hồi thực tế trước khi đưa quy trình vào vận hành.
