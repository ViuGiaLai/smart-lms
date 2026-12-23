"""Consistent chapter and lesson order, including courses without chapters."""
from sqlalchemy import select

from app.models.course_section import CourseSection
from app.models.lesson import Lesson


def ordered_lessons(course_id: int, *columns):
    return (
        select(*columns).select_from(Lesson)
        .outerjoin(CourseSection, CourseSection.id == Lesson.section_id)
        .where(Lesson.course_id == course_id)
        .order_by(CourseSection.order_index.asc().nulls_last(), CourseSection.id.asc().nulls_last(),
                  Lesson.order_index, Lesson.id)
    )
