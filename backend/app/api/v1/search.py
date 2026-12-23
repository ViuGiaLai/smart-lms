"""Role-aware, bounded search for the dashboard command palette."""
from fastapi import APIRouter, Depends, Query
from sqlalchemy import column, func, literal, select, table, true, union_all
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.classes import visible_classes
from app.core.database import get_db
from app.core.security import get_current_active_user
from app.models.assignment import Assignment
from app.models.course import Course, CourseStatus
from app.models.enrollment import Enrollment
from app.models.lesson import Lesson
from app.models.quiz import Quiz
from app.models.teaching import CourseClass
from app.models.user import User, UserRole
from app.services.enrollment_service import assignment_scope
from app.services.search_text import folded_column, fold_query

router = APIRouter(tags=["Search"])


@router.get("/search")
async def quick_search(q: str = Query(min_length=2, max_length=90),
                       user: User = Depends(get_current_active_user), db: AsyncSession = Depends(get_db)):
    term = " ".join(fold_query(q).split())
    if len(term) < 2:
        return {"data": []}

    student = user.role == UserRole.student
    if student:
        enrolled = Course.id.in_(select(Enrollment.course_id).where(Enrollment.user_id == user.id))
        published = Course.status == CourseStatus.published
        catalog = published & (Course.is_internal.is_(False) | enrolled)
        content = published & enrolled
    elif user.role == UserRole.instructor:
        catalog = content = Course.instructor_id == user.id
    elif user.role == UserRole.admin:
        catalog = content = true()
    else:
        return {"data": []}

    def hits(kind, stmt, key, title, context, extra=None):
        text = title if extra is None else func.concat(title, " ", extra)
        folded = folded_column(text)
        return (stmt.with_only_columns(literal(kind).label("kind"), key.label("item_id"),
                                       Course.id.label("course_id"), title.label("title"),
                                       context.label("context"))
                .where(folded.contains(term, autoescape=True))
                .order_by(folded.startswith(term, autoescape=True).desc(), key.desc()).limit(4))

    def child(model):
        return select(model).join(Course, Course.id == model.course_id).where(content)

    tasks = child(Assignment)
    if student:
        tasks = tasks.where(assignment_scope(user.id))
    queries = [
        hits("course", select(Course).join(User, User.id == Course.instructor_id).where(catalog),
             Course.id, Course.title, User.name, User.name),
        hits("class", visible_classes(user), CourseClass.id, CourseClass.name, CourseClass.code, CourseClass.code),
        hits("lesson", child(Lesson), Lesson.id, Lesson.title, Course.title),
        hits("assignment", tasks, Assignment.id, Assignment.title, Course.title),
        hits("quiz", child(Quiz), Quiz.id, Quiz.title, Course.title),
    ]
    if student:
        sources = table("study_sources", column("id"), column("user_id"), column("title"))
        title = folded_column(sources.c.title)
        queries.append(select(literal("source"), sources.c.id, literal(None), sources.c.title, literal("Tài liệu cá nhân"))
                       .where(sources.c.user_id == user.id, title.contains(term, autoescape=True))
                       .order_by(title.startswith(term, autoescape=True).desc(), sources.c.id.desc()).limit(4))
    results = await db.execute(union_all(*queries))
    items = []
    for kind, item, cid, title, context in results:
        course = f"/courses/{cid}"
        manage = course if student or user.role == UserRole.admin else course + "/manage"
        href = {
            "source": f"/tutor?id={item}",
            "class": f"/classes/{item}",
            "course": manage,
            "lesson": f"{course}/learn?lessonId={item}" + ("" if student else "&preview=true"),
            "assignment": f"{course}{'' if student else '/manage'}?assignment={item}#assignments",
            "quiz": f"/quiz/{item}?courseId={cid}" if student else f"/quiz/bank?preview={item}",
        }[kind]
        items.append(dict(kind=kind, label=title, context=context, href=href))
    return {"data": items}
