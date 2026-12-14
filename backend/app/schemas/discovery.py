from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any, Literal
from urllib.parse import urlsplit
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

DiscoveryStatusLiteral = Literal["pending", "approved", "rejected", "converted"]


class DiscoveryJobCreate(BaseModel):
    topic: str = Field(..., min_length=2, max_length=512, description="Chủ đề môn học đại học cần khám phá (VD: 'Toán cao cấp & Giải tích', 'Lập trình Fullstack Next.js/FastAPI', 'Tiếng Anh chuyên ngành CNTT')")
    target_level: str | None = Field(None, max_length=100, description="Bậc đào tạo mục tiêu (Đại cương, Cơ sở ngành, Chuyên ngành, Đồ án tốt nghiệp, Chuẩn đầu ra...)")
    domain_category: str | None = Field(None, max_length=100, description="Khoa / Ngành (Khoa CNTT, Khoa Ngoại ngữ, Khoa Kinh tế, Khoa Kỹ thuật...)")
    target_audience: str | None = Field(None, max_length=255, description="Đối tượng (Sinh viên năm 1-2, Sinh viên năm 3-4, Sinh viên làm đồ án...)")


class DiscoveryItemResponse(BaseModel):
    id: int
    job_id: int
    item_type: str
    title: str
    description: str | None = None
    source_url: str | None = None
    provider_name: str | None = None
    metadata_info: dict[str, Any] | None = None
    order_index: int
    status: DiscoveryStatusLiteral
    created_at: datetime

    model_config = {"from_attributes": True}


class DiscoveryJobResponse(BaseModel):
    id: int
    user_id: int
    topic: str
    target_level: str | None = None
    domain_category: str | None = None
    status: DiscoveryStatusLiteral
    summary: str | None = None
    proposed_blueprint: dict[str, Any] | None = None
    items: list[DiscoveryItemResponse] = []
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


ShortTitle = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=512)]


class SuggestedResource(BaseModel):
    model_config = ConfigDict(extra="allow")

    @field_validator("video_url", "resources_url", "url", "thumbnail", check_fields=False, mode="before")
    @classmethod
    def usable_link(cls, value):
        if not isinstance(value, str):
            return None
        value = value.strip()
        try:
            parts = urlsplit(value)
            if parts.scheme in {"http", "https"} and parts.hostname and not parts.username and len(value) <= 1024:
                return value
        except ValueError:
            pass
        return None


class SuggestedLesson(SuggestedResource):
    title: ShortTitle
    description: str | None = None
    video_url: str | None = None
    resources_url: str | None = None


class SuggestedReference(SuggestedResource):
    title: ShortTitle
    description: str | None = None
    url: str | None = None
    provider: str | None = Field(None, max_length=255)


class DiscoveryBlueprint(SuggestedResource):
    course_title: ShortTitle | None = None
    description: str | None = None
    summary: str | None = None
    thumbnail: str | None = Field(None, max_length=512)
    domain: str | None = Field(None, max_length=255)
    category_slug: str | None = None
    level_code: str | None = None
    grade_label: str | None = Field(None, max_length=100)
    level_label: str | None = Field(None, max_length=50)
    proficiency_level: str | None = Field(None, max_length=50)
    target_audience: str | None = Field(None, max_length=255)
    language: str | None = Field(None, max_length=20)
    outcomes: list[str] = Field(default_factory=list)
    prerequisites: list[str] = Field(default_factory=list)
    lessons: list[SuggestedLesson] = Field(min_length=1)
    references: list[SuggestedReference] = Field(default_factory=list)


class ConvertDiscoveryToCourseRequest(BaseModel):
    title: ShortTitle | None = None
    price: float = Field(0, ge=0, le=9999999999.99, allow_inf_nan=False)
    auto_publish: bool = False
