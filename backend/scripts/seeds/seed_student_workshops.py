"""Run from backend with python -m scripts.seeds.seed_student_workshops."""
import asyncio
import json
from pathlib import Path

from sqlalchemy import func, select, text

from app.core.cache import invalidate_course_caches
from app.core.database import AsyncSessionLocal, engine
from app.models.assignment import Assignment
from app.models.audit_log import AuditLog
from app.models.category import LearningCategory
from app.models.course import Course, CourseStatus
from app.models.course_section import CourseSection
from app.models.education_level import EducationLevel
from app.models.lesson import Lesson
from app.models.quiz import Quiz, QuizQuestion
from app.models.user import User, UserRole
from app.services.course_service import CourseService

DATA = Path(__file__).parent / "data" / "student_workshops.json"
YEARS = {"GENERAL": "năm 1–2", "FOUNDATION": "năm 2–3", "MAJOR": "năm 3–4", "CAPSTONE": "năm cuối"}
RUBRIC = [{"name": "Độ chính xác của sản phẩm", "max_score": 5},
          {"name": "Giải thích cách thực hiện", "max_score": 3},
          {"name": "Trình bày và kiểm tra kết quả", "max_score": 2}]


async def seed(db, items):
    await db.execute(text("select pg_advisory_xact_lock(38462592)"))
    categories = {c.slug: c for c in await db.scalars(
        select(LearningCategory).where(LearningCategory.is_active))}
    levels = {e.code: e.id for e in await db.scalars(
        select(EducationLevel).where(EducationLevel.is_active))}
    owners = dict((await db.execute(
        select(Course.slug, User).join(User, Course.instructor_id == User.id).where(
            Course.slug.in_([item["owner_source"] for item in items]),
            User.is_active, User.role == UserRole.instructor))).all())
    existing = (await db.execute(select(Course.slug, Course.title).where(
        Course.slug.in_(["sv-" + item["slug"] for item in items]) |
        func.lower(func.trim(Course.title)).in_([item["title"].lower() for item in items])))).all()
    slugs = {row.slug for row in existing}
    titles = {row.title.strip().casefold() for row in existing}
    pending = []
    for index, item in enumerate(items):
        slug = "sv-" + item["slug"]
        title = item["title"]
        if slug in slugs or title.casefold() in titles:
            continue
        slugs.add(slug)
        titles.add(title.casefold())
        owner = owners[item["owner_source"]]
        category = categories[item["category"]]
        level = item["level"]
        lessons = item["lessons"]
        if len(item["sections"]) != 2 or len(lessons) != 4:
            raise ValueError(title)
        course = Course(
            slug=slug, title=title, instructor_id=owner.id, category_id=category.id,
            category=category.name, education_level_id=levels[level], language="vi",
            thumbnail=f"/workshops/{item['slug']}.svg", price=0, is_internal=False,
            status=CourseStatus.draft, grade_label="Đại học " + YEARS[level],
            target_audience="Sinh viên " + YEARS[level],
            level="intermediate" if level in ("MAJOR", "CAPSTONE") else "beginner",
            description=" • ".join(item["sections"]) + ".\n\nBài tập cuối khóa\n" + item["project"],
            outcomes=[lesson["title"] for lesson in lessons],
            prerequisites=["Kiến thức cơ bản về " + category.name] if level in ("MAJOR", "CAPSTONE")
            else ["Có thể sử dụng trình duyệt và soạn thảo văn bản."],
        )
        db.add(course)
        pending.append((course, owner, item, index))
    await db.flush()
    activities = []
    for course, owner, item, index in pending:
        sections = [CourseSection(course_id=course.id, title=name, order_index=i)
                    for i, name in enumerate(item["sections"], 1)]
        quiz = Quiz(course_id=course.id, title="Tự kiểm tra · " + item["cover"],
                    time_limit=600, pass_score=0.75, description="Chọn một đáp án mỗi câu. Đạt khi đúng ít nhất 3/4 câu.")
        db.add_all([*sections, quiz, Assignment(
            course_id=course.id, title="Bài tập cuối khóa · " + item["cover"],
            instructions=item["project"], max_attempts=2, max_score=10, rubric=RUBRIC)])
        db.add(AuditLog(action="course.seed", target_type="course", target_id=str(course.id),
                        details={"batch": "student-workshops-v1", "slug": course.slug}))
        activities.append((course, sections, quiz, item["lessons"], index))
    await db.flush()
    for course, sections, quiz, lessons, index in activities:
        for i, lesson in enumerate(lessons):
            answers = list(lesson["distractors"])
            key = (index + i) % 3
            answers.insert(key, lesson["answer"])
            if len(answers) != 3 or len(set(answers)) != 3 or not all(answers):
                raise ValueError(lesson["question"])
            db.add(Lesson(course_id=course.id, section_id=sections[i // 2].id, order_index=i+1,
                          title=lesson["title"], duration=600, description=lesson["example"],
                          transcript="Tự luyện\n" + lesson["practice"]))
            db.add(QuizQuestion(quiz_id=quiz.id, question_text=lesson["question"], order_index=i+1,
                                options=[{"key": k, "text": v} for k, v in zip("ABC", answers)],
                                correct_answer="ABC"[key], explanation=lesson["example"]))
    await db.flush()
    for course, owner, _, _ in pending:
        await CourseService.change_status(db, course.id, CourseStatus.published, owner)
    return len(pending)


async def main():
    try:
        items = json.loads(DATA.read_text(encoding="utf-8"))
        async with AsyncSessionLocal.begin() as db:
            created = await seed(db, items)
        print(f"Đã thêm {created}/{len(items)} khóa học.")
        if created:
            await invalidate_course_caches()
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
