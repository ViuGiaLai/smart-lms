# Hướng dẫn khởi chạy SmartTutor LMS

Hệ thống chạy **3 service riêng**, không dùng Docker:

| Service | Cổng | Thư mục |
|---|---|---|
| Frontend (Next.js 14) | `3000` | `frontend` |
| Backend (FastAPI) | `8000` | `backend` |
| AI Service (FastAPI) | `8001` | `ai-service` |

Cơ sở dữ liệu là **PostgreSQL + pgvector trên Supabase (remote)**, không cần chạy PostgreSQL local. Redis là tùy chọn; nếu không có, backend vẫn chạy.

---

## Chạy nhanh trên Windows

Sau khi cài phụ thuộc, cấu hình môi trường và áp dụng migration, chạy trong PowerShell ở thư mục gốc.

```powershell
.\start-lms.ps1
.\start-lms.ps1 -CheckOnly
```

Lệnh đầu khởi động các dịch vụ còn thiếu cùng tiến trình xử lý học liệu. Lệnh thứ hai chỉ kiểm tra. Mở [SmartTutor LMS](http://127.0.0.1:3000). Nhật ký nằm trong `%LOCALAPPDATA%\SmartTutor\logs`. Nếu cổng đang bận, lệnh không dừng ứng dụng đang dùng cổng. Khi kho vector chưa sẵn sàng, tiến trình xử lý học liệu sẽ chờ lần khởi động tiếp theo.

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
và quản trị viên xuất bản hoặc trả về bản nháp kèm lý do.

Smart Tutor LMS hỗ trợ đào tạo trực tuyến theo khóa học. Giảng viên tổ chức chương, bài học, học liệu, bài tập và kiểm tra. Khóa công khai cho phép ghi danh trực tiếp hoặc chờ duyệt. Khóa nội bộ có thể mời qua lớp hoặc ghi danh bằng email. Khóa công khai còn giá lịch sử chuyển sang yêu cầu duyệt mà vẫn giữ học viên hiện có. Không mở lại giao dịch mô phỏng.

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

### Không gian học tập và thẻ ôn tập

Dùng cơ sở dữ liệu đã nâng cấp đến phiên bản Alembic mới nhất. Học viên chọn **Hôm nay** để học tiếp hoặc mở **Khóa học của tôi**. Trong bài đọc, bôi đen đoạn văn và chọn **Hỏi về đoạn này**. Kiểm tra câu hỏi trước khi gửi. Tài liệu riêng ở mục **Hỏi từ tài liệu** chỉ dành cho chủ tài khoản.

- Để luyện lại, chọn **Tiến độ và kết quả → Kết quả và sửa lỗi → Xem bài làm**. Chọn **Làm lại câu này** để tự kiểm tra. Với câu sai đã chấm gắn với bài học, **Cùng AI sửa lỗi** gửi câu hỏi, phương án, lựa chọn ban đầu và đáp án đã công bố cho Gia sư AI theo bài. Điểm và số lượt thi giữ nguyên. Bài chờ chấm không mở tính năng này.
- Trang `/review` cho phép lật thẻ và tự đánh giá. Khi chọn **Ôn lại**, thẻ được hẹn sau 10 phút. Khi chọn **Đã nhớ**, lịch tăng lần lượt 1, 3, 7, 14, 30, 60 ngày rồi giữ ở 60 ngày. Kết quả này chỉ ảnh hưởng lịch ôn. Hệ thống chỉ trả thẻ cho chủ thẻ còn ghi danh vào khóa đang xuất bản.
- Giảng viên dùng **Ghi danh và tự luận** để mở nhanh tối đa năm khóa có nhiều việc chờ nhất. Các khóa còn lại vẫn xử lý được trong **Khóa học của tôi**. Quản trị viên chọn **Khóa học chờ duyệt** để mở danh sách lọc theo trạng thái, tìm theo tên khóa hoặc giảng viên.
- Dùng Ctrl+K hoặc ⌘+K để tìm việc cần làm, phím mũi tên để chọn và Enter để mở. Chức năng tra cứu này dùng từ khóa tiếng Việt và các từ đồng nghĩa, không gửi truy vấn đến nhà cung cấp AI.
- Nếu `GET /health` ở cổng 8001 trả `degraded`, kiểm tra kết nối cơ sở dữ liệu và phần mở rộng vector, sau đó khởi động lại dịch vụ AI. Khi dịch vụ hỏi đáp gián đoạn, API có thể trả trích đoạn gốc từ mô tả hoặc bản chép lời của chính bài đang mở. Trước khi vận hành, cần kiểm chứng thêm việc lập chỉ mục và trả lời có nguồn bằng nhà cung cấp thật.
- Khi phát triển, đặt `NEXT_PUBLIC_QUERY_DEVTOOLS=true` nếu cần hiện công cụ React Query.

### Ghi danh và đánh giá

Sao lưu PostgreSQL trước khi cập nhật. Kiểm tra đúng máy chủ và cơ sở dữ liệu, chạy `python -m alembic current` rồi `python -m alembic upgrade head` trong thư mục backend. Không xóa bảng lịch sử của các chức năng đã gỡ. Khởi động API và frontend cùng phiên bản.

- Trong quản lý khóa học, giảng viên chọn bài bắt buộc, điểm tối thiểu, hạn và số chỗ ghi danh, khóa tiên quyết và quyền cấp chứng nhận. Duyệt đơn áp dụng cho khóa công khai miễn phí.
- Giảng viên phụ trách lớp có thể xếp lịch và điểm danh. Chủ khóa quản lý trọng số và công bố kết quả. Khi điểm hoặc trọng số thay đổi, công bố lại trước khi xác minh chứng nhận.
- Tiến độ bài học chỉ tính bài bắt buộc. Để hoàn tất, học viên phải đạt từng đề và có điểm cho bài tập cần nộp. Dùng điểm cao nhất đã chấm của từng đề và lần nộp bài tập cuối. Khi chưa có chính sách điểm lớp, mỗi hoạt động có trọng số bằng nhau. Mức đạt mặc định là 5/10. Chứng nhận có mã riêng và có thể bị thu hồi.
- Đề chỉ trả câu hỏi khi mở lượt làm. Backend kiểm tra bản nháp hết giờ mỗi 15 giây khi API đang chạy. Nội dung chưa đồng bộ không được tính. Câu tự luận cần giảng viên chấm.

### Hồ sơ và lớp học

- Chạy `python -m alembic upgrade head` trong backend trước khi khởi động bản mới.
- Tài khoản chỉ cần thông tin cá nhân và dữ liệu phục vụ học tập hoặc giảng dạy. Dữ liệu xác minh trước đây được bảo toàn.
- Ảnh đại diện dùng bucket R2 đã cấu hình. Khi chưa có R2, backend lưu ảnh ở
  `MEDIA_ROOT`. Cấu hình `API_PUBLIC_URL` là địa chỉ API mà trình duyệt truy cập
  được và dùng storage bền vững khi triển khai.
- Đổi email yêu cầu SMTP hoạt động và `FRONTEND_URL` đúng địa chỉ truy cập công
  khai. Liên kết xác minh hết hạn sau 30 phút. Xác minh thành công thu hồi các
  phiên và liên kết đặt lại mật khẩu trước đó.
- Tạo lớp theo ngày bắt đầu và kết thúc. Có thể chọn học kỳ có sẵn. Khi không chọn, hệ thống dùng kỳ “Theo lịch lớp” để tương thích dữ liệu cũ. Mã mời chỉ hiển thị khi tạo hoặc đổi mã. Với khóa cần duyệt, học viên phải được ghi danh trước khi vào lớp.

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

## Ôn tập AI theo bài học

Chạy `alembic upgrade head` trước khi khởi động backend. Hai migration 0044 và 0045 tạo hàng đợi trên PostgreSQL, lưu bản ôn tập và làm mới khi nội dung thay đổi. Backend và AI service cần cùng database và khóa nội bộ tương ứng. Backend chạy một tác vụ nền mỗi tiến trình, tự nhận lại công việc quá hạn. Không cần Redis cho hàng đợi này.

- Khi giảng viên lưu bài mới, cập nhật nội dung, phụ đề hoặc học liệu, hệ thống chờ khoảng 8 giây để gộp thay đổi rồi xử lý. Video cần phụ đề, văn bản bài hoặc học liệu đã trích xuất. Tác vụ này không tự nhận dạng tiếng nói.
- Bài cũ chưa có kết quả được đưa vào hàng đợi khi người có quyền vào bài lần đầu. Các lần đọc bản đã lưu không gọi AI. Hạn mức tạo bản ôn tập tính theo giảng viên phụ trách qua AI_SUMMARIZER_DAILY_LIMIT.
- Backend giới hạn đầu vào khoảng 35.000 ký tự, ưu tiên 30.000 ký tự phụ đề khi có thêm tài liệu. Với nguồn dài hơn, hệ thống lấy mẫu từ đầu đến cuối. Nội dung tóm tắt có thể bỏ sót chi tiết.
- Kiểm tra số bài theo trạng thái bằng `SELECT state, count(*) FROM lesson_reviews GROUP BY state`. Khi hết hạn mức, hệ thống tự đợi đến lần đặt lại. Nếu gặp lỗi, hệ thống thử tối đa ba lần tự động. Khi bài thiếu nguồn, bổ sung tài liệu hoặc phụ đề để kích hoạt lại hàng đợi.

## Tách dữ liệu kiểm thử

Khi chạy ứng dụng thường ngày, dùng DATABASE_URL trong từng tệp .env của backend và ai-service. Biến môi trường của cửa sổ lệnh có thể ghi đè tệp .env. Đừng dùng cửa sổ đã cấu hình kiểm thử để khởi động ứng dụng chính.

Kiểm thử tích hợp có ghi dữ liệu yêu cầu LMS_QA_DATABASE=1 và DATABASE_URL được đặt rõ ràng trên tiến trình pytest, trỏ tới PostgreSQL cục bộ với tên database kết thúc bằng _qa hoặc _test. Tạo database riêng và chạy migration trước khi kiểm thử. Kiểm thử tổ chức trên trình duyệt yêu cầu LMS_QA_UI_PORT và LMS_QA_PORT riêng, tránh các cổng 3000, 8000 và 8001. Cấu hình frontend kiểm thử trỏ đến backend kiểm thử trên 127.0.0.1 và chỉ dùng tài khoản @example.org từ tệp LMS_QA_ACCOUNTS.

## Tổ chức và tài khoản cá nhân

Bản này cần migration `0046_card_library`. Sao lưu trước khi chạy `alembic upgrade head` trong thư mục backend với đúng DATABASE_URL. Kiểm tra bằng `alembic current`. Nếu phải quay lại bản ứng dụng cũ, giữ các bảng mới và bản sao lưu. Downgrade 0042 sẽ xóa dữ liệu tổ chức.

1. Đăng ký tài khoản công khai luôn tạo học viên. Học viên chỉ nhập mã mời và chờ duyệt để tham gia tổ chức. Khi người đại diện được xác minh là giảng viên, quản trị viên nền tảng có thể cấp vai trò giảng viên ở **Người dùng và phân quyền**. Giảng viên được ủy quyền vào **Tổ chức của tôi → Đăng ký tổ chức** và cung cấp thông tin xác minh công khai.
2. Quản trị viên nền tảng mở **Quản lý tổ chức → Chờ xác minh**. Kiểm tra người đại diện qua kênh chính thức của đơn vị, đối chiếu các tổ chức đang hoạt động để tránh duyệt trùng, rồi ghi lý do và quyết định. Người đăng ký trở thành chủ sở hữu khi được duyệt.
3. Chủ sở hữu hoặc quản trị viên tổ chức tạo mã mời. Mã hiển thị một lần, dùng được cho nhiều người trong 7 ngày. Đổi mã sẽ làm mất hiệu lực mã cũ. Người nhận nhập mã, sau đó người quản lý duyệt từng yêu cầu trong **Chờ duyệt**.
4. Trong **Thành viên**, chủ sở hữu có thể bổ nhiệm thành viên có tài khoản giảng viên làm quản trị viên rồi đề nghị chuyển quyền cho người đó. Cần hoàn tất chuyển quyền trước khi hạ vai trò của chủ sở hữu. Quản trị viên nền tảng không tham gia bằng mã. Khi người nhận xác nhận, chủ cũ trở thành quản trị viên tổ chức. Quyền quản trị nền tảng không thay đổi.
5. Chủ sở hữu, quản trị viên và giảng viên của đơn vị có thể đăng tin nội bộ, kèm đường dẫn tới khóa học công khai. Thành viên đang hoạt động khác nhận thông báo trong ứng dụng. Việc rời tổ chức sẽ chặn truy cập bảng tin, không ảnh hưởng đến ghi danh cá nhân.

Tư cách thành viên chi phối bảng tin và bộ thẻ chia sẻ trong tổ chức. Vai trò quản lý cho phép duyệt thành viên. Lớp học, học liệu, AI, thanh toán và sổ điểm vẫn áp dụng quyền hiện có theo người dùng và khóa học. Chưa dùng mô hình này để cam kết cách ly toàn bộ dữ liệu giữa các trường.

## Thư viện thẻ ôn tập

- Trong **Thẻ ôn tập → Khám phá**, học viên và giảng viên tìm kiếm theo chủ đề, tên bộ, người tạo hoặc câu hỏi. Phạm vi công khai trong thư viện yêu cầu đăng nhập bằng tài khoản học viên hoặc giảng viên.
- **Tạo bộ thẻ** cho phép nhập 2–60 cặp câu hỏi và đáp án. Bộ mới mặc định riêng tư. Có thể chia sẻ với lớp, tổ chức hoặc công khai. Bộ AI được lập chỉ mục khi bản ôn tập bài học sẵn sàng. Chỉ giảng viên phụ trách và học viên còn quyền ghi danh vào khóa đã xuất bản mới thấy bộ AI này.
- **Lưu** tạo dấu trang. Khi quyền xem bị thu hồi, liên kết đã lưu không mở được nội dung. **Thẻ cá nhân** vẫn giữ các thẻ riêng từ bài học trước đây.
- **Ôn hôm nay** lọc những bộ tự tạo hoặc đã lưu có thẻ đến hạn. Trong chế độ lật thẻ, chọn cần ôn lại để nhắc sau 10 phút hoặc đã nhớ để giãn lịch 1, 3, 7, 14, 30 và 60 ngày. Sửa nội dung sẽ bắt đầu lại lịch của bộ thẻ.
- Trắc nghiệm, viết đáp án và ghép cặp là bài luyện tập. Kết quả không ghi vào sổ điểm. Khi chọn giải thích bằng AI, hệ thống gửi câu hỏi, đáp án mẫu và câu trả lời của bạn đến dịch vụ AI.

### Chạy giao diện đã biên dịch để trình diễn

Khi cổng 3000 đang trống, chạy các lệnh sau ở thư mục dự án để chuyển trang mà không phải đợi biên dịch từng màn hình.

~~~powershell
npm.cmd --prefix frontend run build
if ($LASTEXITCODE -eq 0) { .\start-lms.ps1 -ProductionFrontend }
~~~

Bản này dùng tệp trong `frontend/.next`. Trước khi build lại, dừng tiến trình Next đang phục vụ bản này để tránh lỗi tải tài nguyên. Khi sửa mã, dùng `.\start-lms.ps1` ở chế độ mặc định để tự cập nhật. Script giữ nguyên dịch vụ đã chạy nên cần dừng frontend cũ trước khi đổi chế độ.
