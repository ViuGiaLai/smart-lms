"""Nạp dữ liệu khởi tạo cho hồ sơ và kỳ đào tạo, giữ các mục đã có."""
import asyncio
from collections import Counter
from datetime import date

from sqlalchemy import func, select, text

from app.core.database import AsyncSessionLocal, engine
from app.models.academic import AcademicCatalogItem
from app.models.audit_log import AuditLog

FACULTIES = [
    ("CNTT", "Khoa Công nghệ thông tin", [
        ("KTPM", "Kỹ thuật phần mềm"), ("HTTT", "Hệ thống thông tin"), ("KHDL", "Khoa học dữ liệu")]),
    ("KT", "Khoa Kinh tế", [
        ("QTKD", "Quản trị kinh doanh"), ("KTTC", "Kế toán và tài chính"), ("TMĐT", "Thương mại điện tử")]),
    ("NN", "Khoa Ngoại ngữ", [
        ("NNA", "Ngôn ngữ Anh"), ("NNN", "Ngôn ngữ Nhật"), ("NNH", "Ngôn ngữ Hàn")]),
    ("KTH", "Khoa Kỹ thuật", [
        ("TĐH", "Tự động hóa"), ("ĐĐT", "Điện và điện tử")]),
    ("CB", "Khoa Khoa học cơ bản", [
        ("TOAN", "Toán ứng dụng"), ("KHƯD", "Khoa học ứng dụng")]),
]


async def main():
    created = Counter()
    async with AsyncSessionLocal.begin() as db:
        await db.execute(text("select pg_advisory_xact_lock(54876231)"))

        async def add(kind, code, name, parent=None, start=None, end=None):
            row = await db.scalar(select(AcademicCatalogItem).where(
                AcademicCatalogItem.kind == kind, func.lower(AcademicCatalogItem.code) == code.lower(),
                AcademicCatalogItem.parent_id == parent))
            if row:
                return row
            row = AcademicCatalogItem(kind=kind, code=code, name=name, parent_id=parent,
                                      starts_on=start, ends_on=end, active=True)
            db.add(row)
            await db.flush()
            created[kind] += 1
            return row

        organization = await add("organization", "UDA", "Trường Đại học Đông Á")
        for code, name, subjects in FACULTIES:
            faculty = await add("faculty", code, name, organization.id)
            for subject_code, subject_name in subjects:
                await add("department", subject_code, "Bộ môn " + subject_name, faculty.id)
                major = await add("major", subject_code, subject_name, faculty.id)
                for group in (1, 2):
                    await add("student_group", f"K26-{subject_code}-{group:02}",
                              f"{subject_name} · K26 · Nhóm {group:02}", major.id)
        for kind, items in {
            "title": [("GS", "Giáo sư"), ("PGS", "Phó giáo sư")],
            "degree": [("TS", "Tiến sĩ"), ("THS", "Thạc sĩ"), ("CN", "Cử nhân"), ("KS", "Kỹ sư")],
            "specialization": [("BACKEND", "Lập trình Backend"), ("FRONTEND", "Lập trình Frontend"),
                               ("AI", "Trí tuệ nhân tạo"), ("DATA", "Phân tích dữ liệu"),
                               ("ENGLISH", "Tiếng Anh chuyên ngành"), ("FINANCE", "Tài chính doanh nghiệp")],
        }.items():
            for code, name in items:
                await add(kind, code, name)
        for year in range(2022, 2027):
            await add("admission_year", str(year), f"Khóa tuyển sinh {year}")
        for year in (2025, 2026, 2027):
            academic_year = await add("academic_year", f"{year}-{year+1}", f"Năm học {year}–{year+1}",
                                      start=date(year, 9, 1), end=date(year+1, 8, 31))
            for code, name, start, end in [
                ("HK1", "Học kỳ I", date(year, 9, 1), date(year+1, 1, 31)),
                ("HK2", "Học kỳ II", date(year+1, 2, 1), date(year+1, 6, 30)),
                ("HE", "Học kỳ hè", date(year+1, 7, 1), date(year+1, 8, 31)),
            ]:
                await add("semester", code, f"{name} · {year}–{year+1}", academic_year.id, start, end)
        if created:
            db.add(AuditLog(actor_id=None, action="academic_catalog.seed", target_type="academic_catalog",
                            target_id="initial", details={"created": dict(created), "source": "initial editable dataset"}))
        print("Đã thêm", sum(created.values()), "mục", dict(created))
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
