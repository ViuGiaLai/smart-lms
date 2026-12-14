"""Nạp học phần thực hành và lịch lớp. Chạy từ backend bằng python -m scripts.seeds.seed_practice_term."""
import asyncio
import json
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from secrets import token_urlsafe

from sqlalchemy import select, text

from app.api.v1.classes import invite_digest
from app.core.cache import invalidate_course_caches
from app.core.database import AsyncSessionLocal, engine
from app.models.academic import AcademicCatalogItem
from app.models.assignment import Assignment
from app.models.course import Course, CourseStatus
from app.models.course_section import CourseSection
from app.models.lesson import Lesson
from app.models.quiz import Quiz, QuizQuestion
from app.models.teaching import ClassMeeting, CourseClass
from app.models.user import User
from app.services.course_service import CourseService

ZONE = timezone(timedelta(hours=7))
START = date(2026, 12, 3)
DATA = Path(__file__).parent / "data" / "practice_courses.json"
RUBRIC = [{"name": "Kết quả và tính chính xác", "max_score": 5},
          {"name": "Giải thích phương pháp", "max_score": 3},
          {"name": "Đối chiếu kết quả", "max_score": 2}]


async def insert(db, row):
    db.add(row)
    await db.flush()
    return row


async def period(db, kind, code, name, start, end, parent=None):
    row = await db.scalar(select(AcademicCatalogItem).where(
        AcademicCatalogItem.kind == kind, AcademicCatalogItem.code == code,
        AcademicCatalogItem.parent_id == parent))
    if row:
        if not row.active or (row.starts_on and row.starts_on > start) or (row.ends_on and row.ends_on < end):
            raise ValueError(f"Kỳ đào tạo {code} không khả dụng.")
        return row
    return await insert(db, AcademicCatalogItem(kind=kind, code=code, name=name, starts_on=start,
                        ends_on=end, parent_id=parent))


def exercise(course_id, case, class_id=None, deadline=None):
    return Assignment(course_id=course_id, class_id=class_id, title=case[0], instructions=case[2],
                      due_at=deadline, max_attempts=2, max_score=10, rubric=RUBRIC)


async def seed_course(db, item, semester, position):
    slug = "hoc-phan-thuc-hanh-" + item["code"].lower()
    if await db.scalar(select(Course.id).where(Course.slug == slug)):
        return False
    source = (await db.execute(select(Course).where(Course.slug == item["source"]))).scalar_one()
    course = await insert(db, Course(title=item["topic"] + " – Thực hành", slug=slug,
        description="Học qua hai tình huống: " + " và ".join(c[0].lower() for c in item["cases"])
                    + ". Mỗi tình huống có dữ kiện, cách giải và nhiệm vụ để tự thực hiện.",
        instructor_id=source.instructor_id, category_id=source.category_id, category=source.category,
        education_level_id=source.education_level_id, is_internal=source.is_internal,
        status=CourseStatus.draft, price=0, language="vi", level=source.level,
        prerequisites=["Kiến thức cơ bản của học phần " + source.title],
        outcomes=[c[2] for c in item["cases"]]))
    section = await insert(db, CourseSection(course_id=course.id, title="Tình huống thực hành", order_index=1))
    quiz = await insert(db, Quiz(course_id=course.id, title="Tự kiểm tra · " + item["topic"],
        time_limit=600, pass_score=0.5, description="Trả lời hai câu hỏi dựa trên các tình huống đã học."))
    for i, case in enumerate(item["cases"], 1):
        title, body, task, question, correct, wrong1, wrong2 = case
        db.add(Lesson(course_id=course.id, section_id=section.id, title=title, description=body + "\n\nLuyện tập: " + task,
                      order_index=i, duration=0))
        answers = [wrong1, wrong2]
        index = (position + i) % 3
        answers.insert(index, correct)
        db.add(QuizQuestion(quiz_id=quiz.id, question_text=question, order_index=i,
            options=[{"key": key, "text": answer} for key, answer in zip("ABC", answers)],
            correct_answer="ABC"[index], explanation=body))
    db.add(exercise(course.id, item["cases"][0]))
    for group in (1, 2):
        classroom = await insert(db, CourseClass(course_id=course.id, semester_id=semester.id,
            code=f"TH26-{item['code']}-{group:02d}", name=f"{item['topic']} · Nhóm {group:02d}",
            starts_on=START, ends_on=START + timedelta(days=23), invite_hash=invite_digest(token_urlsafe(20))))
        for week, case in enumerate(item["cases"]):
            day = START + timedelta(days=position + 7 * week)
            when = datetime.combine(day, time(9 if group == 1 else 14), ZONE)
            db.add(ClassMeeting(class_id=classroom.id, title=case[0],
                                starts_at=when, ends_at=when + timedelta(minutes=90)))
        due = datetime.combine(START + timedelta(days=20 + group), time(21), ZONE)
        db.add(exercise(course.id, item["cases"][1], classroom.id, due))
    await db.flush()
    instructor = await db.get(User, source.instructor_id)
    await CourseService.change_status(db, course.id, CourseStatus.published, instructor)
    return True


async def main():
    courses = json.loads(DATA.read_text(encoding="utf-8-sig"))
    async with AsyncSessionLocal.begin() as db:
        await db.execute(text("select pg_advisory_xact_lock(38462591)"))
        year = await period(db, "academic_year", "2026-2027", "Năm học 2026–2027", date(2026, 9, 1), date(2027, 8, 31))
        semester = await period(db, "semester", "HK1", "Học kỳ I · 2026–2027", date(2026, 9, 1), date(2027, 1, 31), year.id)
        created = 0
        for i, item in enumerate(courses):
            created += await seed_course(db, item, semester, i)
    if created:
        await invalidate_course_caches()
    print(f"Học phần thực hành mới: {created}/{len(courses)}")
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
